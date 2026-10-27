import type { RuntimeConfigLogger } from "./types";
import { errorCause } from "./errors";

export type RuntimeConfigEventFields = {
  "runtime-config.connection.connected": Record<string, never>;
  "runtime-config.connection.disconnected": { cause: string };
  "runtime-config.connection.reconnected": Record<string, never>;
  "runtime-config.value.changed": { key: string };
  "runtime-config.value.invalid": { key: string; cause: string };
  "runtime-config.refresh.failed": { key: string; cause: string };
  "runtime-config.watcher.failed": { key: string; cause: string };
};

const definitions: {
  [Event in keyof RuntimeConfigEventFields]: {
    level: "info" | "warn" | "error";
    message: string;
  };
} = {
  "runtime-config.connection.connected": {
    level: "info",
    message: "runtime config connected",
  },
  "runtime-config.connection.disconnected": {
    level: "warn",
    message: "runtime config disconnected",
  },
  "runtime-config.connection.reconnected": {
    level: "info",
    message: "runtime config reconnected",
  },
  "runtime-config.value.changed": {
    level: "info",
    message: "runtime config value changed",
  },
  "runtime-config.value.invalid": {
    level: "warn",
    message: "runtime config value invalid; retaining last known good value",
  },
  "runtime-config.refresh.failed": {
    level: "error",
    message: "runtime config refresh failed; retaining last known good value",
  },
  "runtime-config.watcher.failed": {
    level: "error",
    message: "runtime config watcher failed",
  },
};

export const silentLogger: RuntimeConfigLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

export const emit = <Event extends keyof RuntimeConfigEventFields>(
  log: RuntimeConfigLogger,
  event: Event,
  fields: RuntimeConfigEventFields[Event],
): void => {
  const definition = definitions[event];
  log[definition.level](fields, definition.message);
};

export const causeFields = (error: unknown): { cause: string } => ({
  cause: errorCause(error),
});
