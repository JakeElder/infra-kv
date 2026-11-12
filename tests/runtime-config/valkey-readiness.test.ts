import { EventEmitter } from "node:events";
import { afterEach, expect, mock, test } from "bun:test";
import type { KvAdapterHandlers as RuntimeConfigAdapterHandlers } from "../../src";

class FakeValkey extends EventEmitter {
  static instances: FakeValkey[] = [];
  status = "wait";

  constructor() {
    super();
    FakeValkey.instances.push(this);
  }

  async connect(): Promise<void> {
    this.status = "ready";
  }

  async subscribe(): Promise<void> {}

  async get(): Promise<null> {
    return null;
  }

  disconnect(): void {
    this.status = "end";
  }

  emitReady(): void {
    this.status = "ready";
    this.emit("ready");
  }
}

afterEach(() => {
  mock.restore();
  FakeValkey.instances = [];
});

test("resyncs after both Valkey connections recover", async () => {
  mock.module("iovalkey", () => ({ Valkey: FakeValkey }));
  const modulePath = `../../src/runtime-config/valkey.ts?readiness=${crypto.randomUUID()}`;
  const { createValkeyAdapter } = (await import(
    modulePath
  )) as typeof import("../../src/runtime-config/valkey");
  mock.restore();

  const adapter = createValkeyAdapter({
    url: "valkey://unused",
    namespace: "test",
  });
  let reconnections = 0;
  let resyncs = 0;
  const handlers: RuntimeConfigAdapterHandlers = {
    onInvalidate: () => {},
    onResync: () => {
      resyncs += 1;
    },
    onConnection: (state) => {
      if (state === "reconnected") reconnections += 1;
    },
  };
  await adapter.start([], handlers);
  const [reader, subscriber] = FakeValkey.instances;

  reader.status = "reconnecting";
  subscriber.emitReady();
  expect(resyncs).toBe(0);
  expect(reconnections).toBe(0);

  reader.emitReady();
  expect(resyncs).toBe(1);
  expect(reconnections).toBe(1);
  await adapter.close();
});
