import type { Static, TSchema } from "@sinclair/typebox";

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

export type RuntimeConfigValues<
  Definitions extends RuntimeConfigKeyDefinitions,
> = {
  readonly [Key in keyof Definitions]: RuntimeConfigValue<Definitions, Key>;
};

export type RuntimeConfigConnectionState =
  "connected" | "disconnected" | "reconnected";

export type RuntimeConfigAdapterHandlers = {
  onInvalidate: (key: string) => void;
  onResync: () => void;
  onConnection: (state: RuntimeConfigConnectionState, error?: unknown) => void;
};

export interface RuntimeConfigAdapter {
  start(
    keys: readonly string[],
    handlers: RuntimeConfigAdapterHandlers,
  ): Promise<void>;
  read(key: string): Promise<string | undefined>;
  close(): Promise<void>;
}

export interface MemoryRuntimeConfigAdapter extends RuntimeConfigAdapter {
  set(key: string, raw: string | undefined): void;
}

export type RuntimeConfigLogFields = Record<string, unknown>;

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
  unwatch: () => Promise<void>;
};

export interface RuntimeConfigClient<
  Definitions extends RuntimeConfigKeyDefinitions,
> {
  start(): Promise<void>;
  get<Key extends keyof Definitions>(
    key: Key,
  ): RuntimeConfigValue<Definitions, Key>;
  watch<Key extends keyof Definitions>(
    key: Key,
    watcher: RuntimeConfigWatcher<Definitions, Key>,
  ): RuntimeConfigWatchHandle;
  close(): Promise<void>;
}
