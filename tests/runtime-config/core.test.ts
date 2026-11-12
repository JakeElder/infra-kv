import { describe, expect, test } from "bun:test";
import { Type } from "@sinclair/typebox";
import {
  createMemoryAdapter,
  createRuntimeConfig,
  RuntimeConfigError,
  type RuntimeConfigAdapter,
  type RuntimeConfigAdapterHandlers,
} from "../../src/runtime-config";
import { eventually, testLogger } from "../helpers";

const keys = {
  "maintenance-mode": { schema: Type.Boolean(), defaultValue: false },
};

describe("runtime config core", () => {
  test("hydrates defaults and emits initial and changed watch values", async () => {
    const adapter = createMemoryAdapter();
    const client = createRuntimeConfig({ adapter, keys });
    const changes: { value: boolean; previousValue: boolean | undefined }[] =
      [];
    client.watch("maintenance-mode", (change) => changes.push(change));

    expect(() => client.get("maintenance-mode")).toThrow("NOT_STARTED");
    expect(() => client.get()).toThrow("NOT_STARTED");
    await client.start();
    expect(client.get("maintenance-mode")).toBe(false);
    expect(client.get()).toEqual({ "maintenance-mode": false });
    expect(changes).toEqual([{ value: false, previousValue: undefined }]);

    adapter.set("maintenance-mode", "true");
    await eventually(() => expect(changes.length).toBe(2));
    expect(changes[1]).toEqual({ value: true, previousValue: false });
    expect(client.get("maintenance-mode")).toBe(true);

    adapter.set("maintenance-mode", "true");
    await Bun.sleep(20);
    expect(changes.length).toBe(2);
    await client.close();
  });

  test("retains last known good values and logs invalid updates", async () => {
    const adapter = createMemoryAdapter({
      values: { "maintenance-mode": "true" },
    });
    const { log, records } = testLogger();
    const client = createRuntimeConfig({ adapter, keys, log });
    await client.start();

    adapter.set("maintenance-mode", '"invalid"');
    await eventually(() =>
      expect(records.some((record) => record.message.includes("invalid"))).toBe(
        true,
      ),
    );
    expect(client.get("maintenance-mode")).toBe(true);
    await client.close();
  });

  test("fails initial hydration for invalid values and read failures", async () => {
    const invalid = createRuntimeConfig({
      adapter: createMemoryAdapter({
        values: { "maintenance-mode": '"invalid"' },
      }),
      keys,
    });
    await expect(invalid.start()).rejects.toMatchObject({
      code: "HYDRATE_FAILED",
    });

    const unavailable = createRuntimeConfig({
      adapter: {
        start: async () => {},
        read: async () => {
          throw new Error("unavailable");
        },
        close: async () => {},
      },
      keys,
    });
    await expect(unavailable.start()).rejects.toMatchObject({
      code: "HYDRATE_FAILED",
    });
  });

  test("unwatches without throwing and closes idempotently", async () => {
    const adapter = createMemoryAdapter();
    const client = createRuntimeConfig({ adapter, keys });
    let calls = 0;
    const handle = client.watch("maintenance-mode", () => {
      calls += 1;
    });
    await client.start();
    await handle.unwatch();
    await handle.unwatch();

    adapter.set("maintenance-mode", "true");
    await eventually(() => expect(client.get("maintenance-mode")).toBe(true));
    expect(calls).toBe(1);

    await client.close();
    await client.close();
    expect(() => client.get("maintenance-mode")).toThrow("CLOSED");
    expect(() => client.watch("maintenance-mode", () => {})).toThrow("CLOSED");
  });

  test("contains watcher failures and reports them", async () => {
    const { log, records } = testLogger();
    const client = createRuntimeConfig({
      adapter: createMemoryAdapter(),
      keys,
      log,
    });
    let healthyCalls = 0;
    client.watch("maintenance-mode", () => {
      throw new Error("consumer failed");
    });
    client.watch("maintenance-mode", () => {
      healthyCalls += 1;
    });
    await client.start();

    expect(healthyCalls).toBe(1);
    expect(
      records.some((record) => record.message.includes("watcher failed")),
    ).toBe(true);
    await client.close();
  });

  test("coalesces invalidations arriving during an in-flight read", async () => {
    let handlers: RuntimeConfigAdapterHandlers | undefined;
    let current = "false";
    let reads = 0;
    let blocked = false;
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const adapter: RuntimeConfigAdapter = {
      start: async (_keys, nextHandlers) => {
        handlers = nextHandlers;
      },
      read: async () => {
        reads += 1;
        if (blocked && reads === 2) await gate;
        return current;
      },
      close: async () => {},
    };
    const client = createRuntimeConfig({ adapter, keys });
    await client.start();
    expect(reads).toBe(1);

    blocked = true;
    current = "true";
    handlers!.onInvalidate("maintenance-mode");
    handlers!.onInvalidate("maintenance-mode");
    handlers!.onInvalidate("maintenance-mode");
    await eventually(() => expect(reads).toBe(2));
    release!();
    await eventually(() => expect(client.get("maintenance-mode")).toBe(true));
    await eventually(() => expect(reads).toBe(3));
    expect(reads).toBe(3);
    await client.close();
  });

  test("does not resurrect when closed during initial hydration", async () => {
    let reads = 0;
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const client = createRuntimeConfig({
      adapter: {
        start: async () => {},
        read: async () => {
          reads += 1;
          await gate;
          return "false";
        },
        close: async () => {},
      },
      keys,
    });

    const starting = client.start();
    await eventually(() => expect(reads).toBe(1));
    await client.close();
    release!();
    await starting;

    expect(() => client.get("maintenance-mode")).toThrow("CLOSED");
    await expect(client.start()).rejects.toThrow("CLOSED");
  });

  test("returns snapshots rather than mutable stored references", async () => {
    const adapter = createMemoryAdapter();
    const client = createRuntimeConfig({
      adapter,
      keys: {
        settings: {
          schema: Type.Object({ enabled: Type.Boolean() }),
          defaultValue: { enabled: true },
        },
      },
    });
    await client.start();

    const first = client.get("settings");
    first.enabled = false;
    expect(client.get("settings")).toEqual({ enabled: true });
    const snapshot = client.get();
    snapshot.settings.enabled = false;
    expect(client.get()).toEqual({ settings: { enabled: true } });

    client.watch("settings", (change) => {
      change.value.enabled = false;
    });
    expect(client.get("settings")).toEqual({ enabled: true });
    await client.close();
  });

  test("rejects unknown watcher keys at registration", () => {
    const client = createRuntimeConfig({
      adapter: createMemoryAdapter(),
      keys,
    });
    expect(() => client.watch("unknown" as never, () => {})).toThrow(
      "INVALID_DEFINITION",
    );
  });

  test("rejects invalid key definitions", () => {
    expect(() =>
      createRuntimeConfig({
        adapter: createMemoryAdapter(),
        keys: {
          bad: { schema: Type.Boolean(), defaultValue: "not-boolean" as never },
        },
      }),
    ).toThrow(RuntimeConfigError);
  });
});
