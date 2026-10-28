import { createFileAdapter } from "./adapters/file";
import { createRedisAdapter } from "./adapters/redis";
import { createRuntimeConfig } from "./client";
import type {
  RuntimeConfigAdapter,
  RuntimeConfigClient,
  RuntimeConfigKeyDefinitions,
  RuntimeConfigLogger,
} from "./types";

/** Explicit environment settings accepted by the composition helpers. */
export type RuntimeConfigEnvironment = {
  readonly RUNTIME_CONFIG_BACKEND?: string;
  readonly RUNTIME_CONFIG_FILE?: string;
  readonly RUNTIME_CONFIG_REDIS_DSN?: string;
  readonly RUNTIME_CONFIG_NAMESPACE?: string;
};

/** Select a file or Redis adapter without reading global environment state. */
export const createRuntimeConfigAdapterFromEnv = (
  env: RuntimeConfigEnvironment,
): RuntimeConfigAdapter => {
  const backend = env.RUNTIME_CONFIG_BACKEND ?? "file";
  if (backend === "file") {
    return createFileAdapter({
      path: env.RUNTIME_CONFIG_FILE ?? "./tmp/runtime-config.json",
    });
  }
  if (backend === "redis") {
    if (!env.RUNTIME_CONFIG_REDIS_DSN) {
      throw new Error(
        "RUNTIME_CONFIG_REDIS_DSN is required when RUNTIME_CONFIG_BACKEND=redis",
      );
    }
    if (!env.RUNTIME_CONFIG_NAMESPACE) {
      throw new Error(
        "RUNTIME_CONFIG_NAMESPACE is required when RUNTIME_CONFIG_BACKEND=redis",
      );
    }
    return createRedisAdapter({
      url: env.RUNTIME_CONFIG_REDIS_DSN,
      namespace: env.RUNTIME_CONFIG_NAMESPACE,
    });
  }
  throw new Error("RUNTIME_CONFIG_BACKEND must be file or redis");
};

/** Create a typed client from explicit environment settings and application-owned keys. */
export const createRuntimeConfigFromEnv = <
  const Definitions extends RuntimeConfigKeyDefinitions,
>(options: {
  env: RuntimeConfigEnvironment;
  keys: Definitions;
  log?: RuntimeConfigLogger;
}): RuntimeConfigClient<Definitions> =>
  createRuntimeConfig({
    adapter: createRuntimeConfigAdapterFromEnv(options.env),
    keys: options.keys,
    log: options.log,
  });
