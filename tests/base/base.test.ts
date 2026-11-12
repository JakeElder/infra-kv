import { describe, expect, test } from "bun:test";
import { Type } from "@sinclair/typebox";
import {
  createKvClient,
  createMemoryAdapter,
  createValkeyAdapter,
  kvChannel,
  kvKey,
  KvError,
} from "../../src";
import { eventually, testLogger } from "../helpers";

describe("base client", () => {
  test("keys without a default hydrate absent keys to undefined", async () => {
    const client = createKvClient({
      adapter: createMemoryAdapter(),
      keys: {
        listeners: { schema: Type.Integer() },
        label: { schema: Type.String(), defaultValue: "none" },
      },
    });
    try {
      await client.start();
      expect(client.get("listeners")).toBeUndefined();
      expect(client.get("label")).toBe("none");
    } finally {
      await client.close();
    }
  });

  test("absent without default transitions to a value on invalidate", async () => {
    const adapter = createMemoryAdapter();
    const client = createKvClient({
      adapter,
      keys: { listeners: { schema: Type.Integer() } },
    });
    const seen: (number | undefined)[] = [];
    try {
      await client.start();
      client.watch("listeners", ({ value }) => {
        seen.push(value);
      });
      adapter.set("listeners", "3");
      await eventually(() => {
        expect(seen.at(-1)).toBe(3);
        expect(client.get("listeners")).toBe(3);
      });
    } finally {
      await client.close();
    }
  });

  test("value removed from the backend returns to undefined", async () => {
    const adapter = createMemoryAdapter({ values: { listeners: "7" } });
    const client = createKvClient({
      adapter,
      keys: { listeners: { schema: Type.Integer() } },
    });
    try {
      await client.start();
      expect(client.get("listeners")).toBe(7);
      adapter.set("listeners", undefined);
      await eventually(() => {
        expect(client.get("listeners")).toBeUndefined();
      });
    } finally {
      await client.close();
    }
  });

  test("defaults still apply when declared", async () => {
    const adapter = createMemoryAdapter();
    const client = createKvClient({
      adapter,
      keys: { maintenance: { schema: Type.Boolean(), defaultValue: false } },
    });
    try {
      await client.start();
      expect(client.get("maintenance")).toBe(false);
      adapter.set("maintenance", "true");
      await eventually(() => {
        expect(client.get("maintenance")).toBe(true);
      });
    } finally {
      await client.close();
    }
  });

  test("invalid values keep the last known good value", async () => {
    const adapter = createMemoryAdapter({ values: { listeners: "2" } });
    const { log, records } = testLogger();
    const client = createKvClient({
      adapter,
      keys: { listeners: { schema: Type.Integer() } },
      log,
    });
    try {
      await client.start();
      adapter.set("listeners", '"not-an-integer"');
      await eventually(() => {
        expect(
          records.some((record) => record.message.includes("invalid")),
        ).toBe(true);
      });
      expect(client.get("listeners")).toBe(2);
    } finally {
      await client.close();
    }
  });

  test("log messages default to the kv noun", async () => {
    const adapter = createMemoryAdapter();
    const { log, records } = testLogger();
    const client = createKvClient({
      adapter,
      keys: { flag: { schema: Type.Boolean(), defaultValue: false } },
      log,
    });
    try {
      await client.start();
      expect(records.some((record) => record.message === "kv connected")).toBe(
        true,
      );
    } finally {
      await client.close();
    }
  });

  test("valkey adapter builds keys and channels from the prefix", () => {
    expect(kvKey("infra-kv", "stream-relay", "listeners")).toBe(
      "infra-kv:stream-relay:listeners",
    );
    expect(kvChannel("infra-kv", "stream-relay")).toBe(
      "infra-kv:stream-relay:changes",
    );
    expect(() =>
      createValkeyAdapter({
        url: "valkey://localhost:6379",
        prefix: "",
        namespace: "test",
      }),
    ).toThrow(KvError);
  });
});
