import { Valkey, type RedisOptions as ValkeyOptions } from "iovalkey";
import { KvError } from "../errors";
import type { KvAdapter, KvAdapterHandlers } from "../types";

/** Return the current-state key for a namespaced logical key. */
export const kvKey = (prefix: string, namespace: string, key: string): string =>
  `${prefix}:${namespace}:${key}`;

/** Return the PubSub invalidation channel for a namespace. */
export const kvChannel = (prefix: string, namespace: string): string =>
  `${prefix}:${namespace}:changes`;

/** Create a Valkey adapter with separate reader and reconnecting subscriber connections. */
export const createValkeyAdapter = (options: {
  url: string;
  prefix: string;
  namespace: string;
  retryDelayMs?: number;
}): KvAdapter => {
  if (
    options.namespace.length === 0 ||
    options.namespace.includes(":") ||
    /\s/.test(options.namespace)
  ) {
    throw new KvError("INVALID_NAMESPACE");
  }
  if (options.prefix.length === 0 || /\s/.test(options.prefix)) {
    throw new KvError("INVALID_PREFIX");
  }

  const channel = kvChannel(options.prefix, options.namespace);
  const retryDelayMs = options.retryDelayMs ?? 1_000;
  const common: ValkeyOptions = {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    retryStrategy: () => retryDelayMs,
  };
  const reader = new Valkey(options.url, {
    ...common,
    connectionName: `${options.prefix}:${options.namespace}:reader`,
  });
  const subscriber = new Valkey(options.url, {
    ...common,
    connectionName: `${options.prefix}:${options.namespace}:subscriber`,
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
        throw new KvError("ADAPTER_FAILURE", { cause: error });
      }
    },
    read: async (key) => {
      if (closed) throw new KvError("CLOSED", { key });
      try {
        return (
          (await reader.get(kvKey(options.prefix, options.namespace, key))) ??
          undefined
        );
      } catch (error) {
        throw new KvError("ADAPTER_FAILURE", {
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
