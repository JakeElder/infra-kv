import { afterEach, describe, expect, test } from "bun:test";
import { Valkey } from "iovalkey";
import { Type } from "@sinclair/typebox";
import {
  createValkeyAdapter,
  createRuntimeConfig,
  runtimeConfigValkeyChannel,
  runtimeConfigValkeyKey,
} from "../../src/runtime-config";
import { eventually, testLogger } from "../helpers";

const url = process.env.TEST_VALKEY_URL;
const integration = url ? describe : describe.skip;
const closers: (() => Promise<void>)[] = [];
const connections: Valkey[] = [];

afterEach(async () => {
  for (const close of closers.splice(0)) await close();
  await Promise.all(
    connections.splice(0).map(async (connection) => {
      connection.disconnect();
    }),
  );
});

integration("valkey adapter integration", () => {
  test("publishes invalidations, retains invalid values, and resyncs on reconnect", async () => {
    const namespace = `test-${crypto.randomUUID()}`;
    const key = runtimeConfigValkeyKey(namespace, "maintenance-mode");
    const channel = runtimeConfigValkeyChannel(namespace);
    const admin = new Valkey(url!);
    connections.push(admin);
    const { log, records } = testLogger();
    const client = createRuntimeConfig({
      adapter: createValkeyAdapter({ url: url!, namespace, retryDelayMs: 100 }),
      keys: {
        "maintenance-mode": { schema: Type.Boolean(), defaultValue: false },
      },
      log,
    });
    closers.push(() => client.close());

    try {
      await client.start();
      expect(client.get("maintenance-mode")).toBe(false);

      await admin
        .multi()
        .set(key, "true")
        .publish(channel, "maintenance-mode")
        .exec();
      await eventually(() => expect(client.get("maintenance-mode")).toBe(true));

      await admin.set(key, '"invalid"');
      await admin.publish(channel, "maintenance-mode");
      await eventually(() =>
        expect(
          records.some((record) => record.message.includes("invalid")),
        ).toBe(true),
      );
      expect(client.get("maintenance-mode")).toBe(true);

      const clients = (await admin.call("CLIENT", "LIST")) as string;
      const ids = clients
        .split("\n")
        .filter((line) => line.includes(`name=runtime-config:${namespace}:`))
        .map((line) => line.match(/(?:^| )id=([0-9]+)/)?.[1]);
      expect(ids.length).toBe(2);
      for (const id of ids) {
        await admin.call("CLIENT", "KILL", "ID", id!);
      }
      await admin.set(key, "false");
      await eventually(
        () => expect(client.get("maintenance-mode")).toBe(false),
        5_000,
      );
      expect(
        records.some((record) => record.message.includes("reconnected")),
      ).toBe(true);
    } finally {
      await admin.del(key);
    }
  }, 10_000);
});
