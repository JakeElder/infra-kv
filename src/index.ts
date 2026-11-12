export { createKvClient } from "./client";
export { createMemoryAdapter } from "./adapters/memory";
export { createValkeyAdapter, kvChannel, kvKey } from "./adapters/valkey";
export { KvError, KvErrorCode, errorCause } from "./errors";
export { causeFields, createEventCatalog, emit, silentLogger } from "./events";
export type { KvEventCatalog, KvEventDefinition } from "./events";
export type {
  KvAdapter,
  KvAdapterHandlers,
  KvChange,
  KvClient,
  KvConnectionState,
  KvKeyDefinition,
  KvKeyDefinitions,
  KvLogFields,
  KvLogger,
  KvMemoryAdapter,
  KvValue,
  KvValues,
  KvWatchHandle,
  KvWatcher,
} from "./types";
