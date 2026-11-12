import {
  createValkeyAdapter as createBaseValkeyAdapter,
  kvChannel,
  kvKey,
} from "../adapters/valkey";

/** Wire prefix for the runtime-config registry on the shared infra-kv instance. */
export const RUNTIME_CONFIG_PREFIX = "runtime-config";

/** Return the current-state Valkey key for a namespaced logical key. */
export const runtimeConfigValkeyKey = (
  namespace: string,
  key: string,
): string => kvKey(RUNTIME_CONFIG_PREFIX, namespace, key);

/** Return the PubSub invalidation channel for a namespace. */
export const runtimeConfigValkeyChannel = (namespace: string): string =>
  kvChannel(RUNTIME_CONFIG_PREFIX, namespace);

/** Create the runtime-config Valkey adapter over the shared base adapter. */
export const createValkeyAdapter = (options: {
  url: string;
  namespace: string;
  retryDelayMs?: number;
}) =>
  createBaseValkeyAdapter({
    ...options,
    prefix: RUNTIME_CONFIG_PREFIX,
  });
