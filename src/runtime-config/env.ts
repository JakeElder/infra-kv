import { createFileAdapter } from "./adapters/file";
import { createValkeyAdapter } from "./valkey";
import { createKvClient } from "../client";
import type { KvAdapter, KvClient, KvKeyDefinitions, KvLogger } from "../types";

/** Explicit environment settings accepted by the composition helpers. */
export type RuntimeConfigEnvironment = {
  readonly RUNTIME_CONFIG_BACKEND?: string;
  readonly RUNTIME_CONFIG_FILE?: string;
  readonly RUNTIME_CONFIG_VALKEY_DSN?: string;
  readonly RUNTIME_CONFIG_NAMESPACE?: string;
};

/** Select a file or Valkey adapter without reading global environment state. */
export const createRuntimeConfigAdapterFromEnv = (
  env: RuntimeConfigEnvironment,
): KvAdapter => {
  const backend = env.RUNTIME_CONFIG_BACKEND ?? "file";
  if (backend === "file") {
    return createFileAdapter({
      path: env.RUNTIME_CONFIG_FILE ?? "./tmp/runtime-config.json",
    });
  }
  if (backend === "valkey") {
    if (!env.RUNTIME_CONFIG_VALKEY_DSN) {
      throw new Error(
        "RUNTIME_CONFIG_VALKEY_DSN is required when RUNTIME_CONFIG_BACKEND=valkey",
      );
    }
    if (!env.RUNTIME_CONFIG_NAMESPACE) {
      throw new Error(
        "RUNTIME_CONFIG_NAMESPACE is required when RUNTIME_CONFIG_BACKEND=valkey",
      );
    }
    return createValkeyAdapter({
      url: env.RUNTIME_CONFIG_VALKEY_DSN,
      namespace: env.RUNTIME_CONFIG_NAMESPACE,
    });
  }
  throw new Error("RUNTIME_CONFIG_BACKEND must be file or valkey");
};

/** Create a typed client from explicit environment settings and application-owned keys. */
export const createRuntimeConfigFromEnv = <
  const Definitions extends KvKeyDefinitions,
>(options: {
  env: RuntimeConfigEnvironment;
  keys: Definitions;
  log?: KvLogger;
}): KvClient<Definitions> =>
  createKvClient({
    adapter: createRuntimeConfigAdapterFromEnv(options.env),
    keys: options.keys,
    log: options.log,
    events: { name: "runtime config" },
  });
