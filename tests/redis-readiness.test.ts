import { EventEmitter } from "node:events";
import { afterEach, expect, mock, test } from "bun:test";
import type { RuntimeConfigAdapterHandlers } from "../src/types";

class FakeRedis extends EventEmitter {
  static instances: FakeRedis[] = [];
  status = "wait";

  constructor() {
    super();
    FakeRedis.instances.push(this);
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
  FakeRedis.instances = [];
});

test("resyncs after both Redis connections recover", async () => {
  mock.module("ioredis", () => ({ Redis: FakeRedis }));
  const modulePath = `../src/adapters/redis.ts?readiness=${crypto.randomUUID()}`;
  const { createRedisAdapter } = (await import(
    modulePath
  )) as typeof import("../src/adapters/redis");
  mock.restore();

  const adapter = createRedisAdapter({
    url: "redis://unused",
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
  const [reader, subscriber] = FakeRedis.instances;

  reader.status = "reconnecting";
  subscriber.emitReady();
  expect(resyncs).toBe(0);
  expect(reconnections).toBe(0);

  reader.emitReady();
  expect(resyncs).toBe(1);
  expect(reconnections).toBe(1);
  await adapter.close();
});
