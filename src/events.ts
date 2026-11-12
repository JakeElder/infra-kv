import type { KvLogger } from "./types";
import { errorCause } from "./errors";

export type KvEventDefinition = {
  level: "info" | "warn" | "error";
  message: string;
};
export type KvEventCatalog = Record<string, KvEventDefinition>;

/**
 * Event levels and messages for one registry; `name` reads inside messages.
 * Keys are internal identifiers; fields must exclude raw values.
 */
export const createEventCatalog = (name: string): KvEventCatalog => ({
  "connection.connected": {
    level: "info",
    message: `${name} connected`,
  },
  "connection.disconnected": {
    level: "warn",
    message: `${name} disconnected`,
  },
  "connection.reconnected": {
    level: "info",
    message: `${name} reconnected`,
  },
  "value.changed": {
    level: "info",
    message: `${name} value changed`,
  },
  "value.invalid": {
    level: "warn",
    message: `${name} value invalid; retaining last known good value`,
  },
  "refresh.failed": {
    level: "error",
    message: `${name} refresh failed; retaining last known good value`,
  },
  "watcher.failed": {
    level: "error",
    message: `${name} watcher failed`,
  },
});

export const silentLogger: KvLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

export const emit = (
  log: KvLogger,
  catalog: KvEventCatalog,
  event: string,
  fields: Record<string, unknown>,
): void => {
  const definition = catalog[event];
  if (definition === undefined) return;
  log[definition.level](fields, definition.message);
};

export const causeFields = (error: unknown): { cause: string } => ({
  cause: errorCause(error),
});
