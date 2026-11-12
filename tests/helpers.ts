import type {
  KvLogFields as RuntimeConfigLogFields,
  KvLogger as RuntimeConfigLogger,
} from "../src";

export type LogRecord = {
  level: string;
  fields: RuntimeConfigLogFields;
  message: string;
};

export const testLogger = (): {
  log: RuntimeConfigLogger;
  records: LogRecord[];
} => {
  const records: LogRecord[] = [];
  const write =
    (level: string) => (fields: RuntimeConfigLogFields, message: string) => {
      records.push({ level, fields, message });
    };
  return {
    records,
    log: {
      debug: write("debug"),
      info: write("info"),
      warn: write("warn"),
      error: write("error"),
    },
  };
};

export const eventually = async (
  assertion: () => void | Promise<void>,
  timeoutMs = 2_000,
): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      await assertion();
      return;
    } catch (error) {
      lastError = error;
      await Bun.sleep(10);
    }
  }
  throw lastError ?? new Error("condition did not become true");
};
