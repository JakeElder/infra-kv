import { Redis, type RedisOptions } from "ioredis";
import { RuntimeConfigError } from "../errors";
import type {
  RuntimeConfigAdapter,
  RuntimeConfigAdapterHandlers,
} from "../types";

/** Return the current-state Redis key for a namespaced logical key. */
export const runtimeConfigRedisKey = (namespace: string, key: string): string =>
  `runtime-config:${namespace}:${key}`;

/** Return the PubSub invalidation channel for a namespace. */
export const runtimeConfigRedisChannel = (namespace: string): string =>
  `runtime-config:${namespace}:changes`;

/** Create a Redis adapter with separate reader and reconnecting subscriber connections. */
export const createRedisAdapter = (options: {
  url: string;
  namespace: string;
  retryDelayMs?: number;
}): RuntimeConfigAdapter => {
  if (
    options.namespace.length === 0 ||
    options.namespace.includes(":") ||
    /\s/.test(options.namespace)
  ) {
    throw new RuntimeConfigError("INVALID_NAMESPACE");
  }

  const channel = runtimeConfigRedisChannel(options.namespace);
  const retryDelayMs = options.retryDelayMs ?? 1_000;
  const common: RedisOptions = {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    retryStrategy: () => retryDelayMs,
  };
  const reader = new Redis(options.url, {
    ...common,
    connectionName: `runtime-config:${options.namespace}:reader`,
  });
  const subscriber = new Redis(options.url, {
    ...common,
    connectionName: `runtime-config:${options.namespace}:subscriber`,
  });
  const reported = new WeakSet<object>();
  let started = false;
  let closed = false;

  return {
    start: async (_keys, handlers) => {
      closed = false;
      const report = (error: unknown) => {
        if (!started || closed) return;
        if (typeof error === "object" && error !== null) {
          if (reported.has(error)) return;
          reported.add(error);
        }
        handlers.onConnection("disconnected", error);
      };
      reader.on("error", report);
      subscriber.on("error", report);
      subscriber.on("message", (receivedChannel, key) => {
        if (
          started &&
          !closed &&
          receivedChannel === channel &&
          key.length > 0
        ) {
          handlers.onInvalidate(key);
        }
      });
      const resyncWhenReady = () => {
        if (!started || closed) return;
        if (reader.status !== "ready" || subscriber.status !== "ready") {
          return;
        }
        handlers.onConnection("reconnected");
        handlers.onResync();
      };
      reader.on("ready", resyncWhenReady);
      subscriber.on("ready", resyncWhenReady);

      try {
        await Promise.all([reader.connect(), subscriber.connect()]);
        await subscriber.subscribe(channel);
        started = true;
        handlers.onConnection("connected");
      } catch (error) {
        reader.disconnect();
        subscriber.disconnect();
        throw new RuntimeConfigError("ADAPTER_FAILURE", { cause: error });
      }
    },
    read: async (key) => {
      if (closed) throw new RuntimeConfigError("CLOSED", { key });
      try {
        return (
          (await reader.get(runtimeConfigRedisKey(options.namespace, key))) ??
          undefined
        );
      } catch (error) {
        throw new RuntimeConfigError("ADAPTER_FAILURE", {
          cause: error,
          key,
        });
      }
    },
    close: async () => {
      closed = true;
      started = false;
      reader.disconnect();
      subscriber.disconnect();
    },
  };
};
