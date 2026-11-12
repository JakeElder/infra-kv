import type { Static, TSchema } from "@sinclair/typebox";
import { createKvClient } from "../client";
import type { KvAdapter, KvClient, KvLogger } from "../types";

/** Schema and fallback for one application-owned logical config key. */
export type RuntimeConfigKeyDefinition<S extends TSchema = TSchema> = {
  schema: S;
  defaultValue: Static<S>;
};

export type RuntimeConfigKeyDefinitions = Record<
  string,
  RuntimeConfigKeyDefinition
>;

/** Create a typed runtime-config client with legacy log wording. */
export const createRuntimeConfig = <
  const Definitions extends RuntimeConfigKeyDefinitions,
>(options: {
  adapter: KvAdapter;
  keys: Definitions;
  log?: KvLogger;
}): KvClient<Definitions> =>
  createKvClient({
    adapter: options.adapter,
    keys: options.keys,
    log: options.log,
    events: { name: "runtime config" },
  });

export {
  createRuntimeConfigAdapterFromEnv,
  createRuntimeConfigFromEnv,
} from "./env";
export type { RuntimeConfigEnvironment } from "./env";

export { createFileAdapter } from "./adapters/file";
export { createMemoryAdapter } from "../adapters/memory";
export {
  createValkeyAdapter,
  runtimeConfigValkeyChannel,
  runtimeConfigValkeyKey,
} from "./valkey";

export {
  KvError as RuntimeConfigError,
  KvErrorCode as RuntimeConfigErrorCode,
} from "../errors";
export { errorCause } from "../errors";
export type {
  KvAdapter as RuntimeConfigAdapter,
  KvAdapterHandlers as RuntimeConfigAdapterHandlers,
  KvChange as RuntimeConfigChange,
  KvClient as RuntimeConfigClient,
  KvConnectionState as RuntimeConfigConnectionState,
  KvKeyDefinitions as RuntimeConfigKeyDefinitionsBase,
  KvLogFields as RuntimeConfigLogFields,
  KvLogger as RuntimeConfigLogger,
  KvMemoryAdapter as MemoryRuntimeConfigAdapter,
  KvValue as RuntimeConfigValue,
  KvValues as RuntimeConfigValues,
  KvWatchHandle as RuntimeConfigWatchHandle,
  KvWatcher as RuntimeConfigWatcher,
} from "../types";
