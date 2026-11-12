import type { Static, TSchema } from "@sinclair/typebox";

/** Schema and optional fallback for one application-owned logical key. */
export type KvKeyDefinition<S extends TSchema = TSchema> = {
  schema: S;
  /**
   * Fallback when the backend has no value. Config registries always supply
   * one; live-state registries omit it so an absent key hydrates to undefined.
   */
  defaultValue?: Static<S>;
};

export type KvKeyDefinitions = Record<string, KvKeyDefinition>;

/** A key's value; undefined is part of the domain when no default is set. */
export type KvValue<
  Definitions extends KvKeyDefinitions,
  Key extends keyof Definitions,
> = [Definitions[Key]] extends [{ defaultValue: unknown }]
  ? Static<Definitions[Key]["schema"]>
  : Static<Definitions[Key]["schema"]> | undefined;

/** Complete typed snapshot for a key registry. */
export type KvValues<Definitions extends KvKeyDefinitions> = {
  readonly [Key in keyof Definitions]: KvValue<Definitions, Key>;
};

export type KvConnectionState = "connected" | "disconnected" | "reconnected";

/** Invalidation, resynchronization, and connection callbacks supplied by the client. */
export type KvAdapterHandlers = {
  onInvalidate: (key: string) => void;
  onResync: () => void;
  onConnection: (state: KvConnectionState, error?: unknown) => void;
};

/**
 * Raw JSON storage and invalidation I/O; validation belongs to the client.
 */
export interface KvAdapter {
  /** Start I/O and subscribe before the client hydrates the supplied keys. */
  start(keys: readonly string[], handlers: KvAdapterHandlers): Promise<void>;
  /** Read one raw JSON value, or undefined when the key is absent. */
  read(key: string): Promise<string | undefined>;
  /** Release I/O resources without throwing during teardown. */
  close(): Promise<void>;
}

export interface KvMemoryAdapter extends KvAdapter {
  /** Set or remove raw JSON and invalidate the key. */
  set(key: string, raw: string | undefined): void;
}

export type KvLogFields = Record<string, unknown>;

/** Structured logging port; fields and messages must exclude raw values. */
export interface KvLogger {
  debug(fields: KvLogFields, message: string): void;
  info(fields: KvLogFields, message: string): void;
  warn(fields: KvLogFields, message: string): void;
  error(fields: KvLogFields, message: string): void;
}

export type KvChange<
  Definitions extends KvKeyDefinitions,
  Key extends keyof Definitions,
> = {
  value: KvValue<Definitions, Key>;
  previousValue: KvValue<Definitions, Key> | undefined;
};

export type KvWatcher<
  Definitions extends KvKeyDefinitions,
  Key extends keyof Definitions,
> = (change: KvChange<Definitions, Key>) => void;

export type KvWatchHandle = {
  /** Remove the watcher; repeated calls are safe. */
  unwatch: () => Promise<void>;
};

/**
 * Typed lifecycle, cached reads, and change watchers for one key registry.
 */
export interface KvClient<Definitions extends KvKeyDefinitions> {
  /** Hydrate all keys and reject if initial I/O or validation fails. */
  start(): Promise<void>;
  /** Return the complete immutable snapshot after start. */
  get(): KvValues<Definitions>;
  /** Return one immutable value after start. @throws NOT_STARTED or CLOSED. */
  get<Key extends keyof Definitions>(key: Key): KvValue<Definitions, Key>;
  /** Observe the hydrated value and subsequent validated changes. */
  watch<Key extends keyof Definitions>(
    key: Key,
    watcher: KvWatcher<Definitions, Key>,
  ): KvWatchHandle;
  /** Stop I/O and remove watchers; repeated calls are safe. */
  close(): Promise<void>;
}
