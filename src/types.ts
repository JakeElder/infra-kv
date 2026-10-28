import type { Static, TSchema } from "@sinclair/typebox";

/** Schema and fallback for one application-owned logical key. */
export type RuntimeConfigKeyDefinition<S extends TSchema = TSchema> = {
  schema: S;
  defaultValue: Static<S>;
};

export type RuntimeConfigKeyDefinitions = Record<
  string,
  RuntimeConfigKeyDefinition
>;

export type RuntimeConfigValue<
  Definitions extends RuntimeConfigKeyDefinitions,
  Key extends keyof Definitions,
> = Static<Definitions[Key]["schema"]>;

/** Complete typed snapshot for a key registry. */
export type RuntimeConfigValues<
  Definitions extends RuntimeConfigKeyDefinitions,
> = {
  readonly [Key in keyof Definitions]: RuntimeConfigValue<Definitions, Key>;
};

export type RuntimeConfigConnectionState =
  "connected" | "disconnected" | "reconnected";

/** Invalidation, resynchronization, and connection callbacks supplied by the client. */
export type RuntimeConfigAdapterHandlers = {
  onInvalidate: (key: string) => void;
  onResync: () => void;
  onConnection: (state: RuntimeConfigConnectionState, error?: unknown) => void;
};

/**
 * Raw JSON storage and invalidation I/O; validation belongs to the client.
 */
export interface RuntimeConfigAdapter {
  /** Start I/O and subscribe before the client hydrates the supplied keys. */
  start(
    keys: readonly string[],
    handlers: RuntimeConfigAdapterHandlers,
  ): Promise<void>;
  /** Read one raw JSON value, or undefined when the key is absent. */
  read(key: string): Promise<string | undefined>;
  /** Release I/O resources without throwing during teardown. */
  close(): Promise<void>;
}

export interface MemoryRuntimeConfigAdapter extends RuntimeConfigAdapter {
  /** Set or remove raw JSON and invalidate the key. */
  set(key: string, raw: string | undefined): void;
}

export type RuntimeConfigLogFields = Record<string, unknown>;

/** Structured logging port; fields and messages must exclude raw config values. */
export interface RuntimeConfigLogger {
  debug(fields: RuntimeConfigLogFields, message: string): void;
  info(fields: RuntimeConfigLogFields, message: string): void;
  warn(fields: RuntimeConfigLogFields, message: string): void;
  error(fields: RuntimeConfigLogFields, message: string): void;
}

export type RuntimeConfigChange<
  Definitions extends RuntimeConfigKeyDefinitions,
  Key extends keyof Definitions,
> = {
  value: RuntimeConfigValue<Definitions, Key>;
  previousValue: RuntimeConfigValue<Definitions, Key> | undefined;
};

export type RuntimeConfigWatcher<
  Definitions extends RuntimeConfigKeyDefinitions,
  Key extends keyof Definitions,
> = (change: RuntimeConfigChange<Definitions, Key>) => void;

export type RuntimeConfigWatchHandle = {
  /** Remove the watcher; repeated calls are safe. */
  unwatch: () => Promise<void>;
};

/**
 * Typed lifecycle, cached reads, and change watchers for one key registry.
 */
export interface RuntimeConfigClient<
  Definitions extends RuntimeConfigKeyDefinitions,
> {
  /** Hydrate all keys and reject if initial I/O or validation fails. */
  start(): Promise<void>;
  /** Return the complete immutable snapshot after start. */
  get(): RuntimeConfigValues<Definitions>;
  /** Return one immutable value after start. @throws NOT_STARTED or CLOSED. */
  get<Key extends keyof Definitions>(
    key: Key,
  ): RuntimeConfigValue<Definitions, Key>;
  /** Observe the hydrated value and subsequent validated changes. */
  watch<Key extends keyof Definitions>(
    key: Key,
    watcher: RuntimeConfigWatcher<Definitions, Key>,
  ): RuntimeConfigWatchHandle;
  /** Stop I/O and remove watchers; repeated calls are safe. */
  close(): Promise<void>;
}
