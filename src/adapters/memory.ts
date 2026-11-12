import type { KvAdapterHandlers, KvMemoryAdapter } from "../types";

/** Create an in-memory adapter whose set method stores raw JSON and invalidates a key. */
export const createMemoryAdapter = (
  options: { values?: Record<string, string | undefined> } = {},
): KvMemoryAdapter => {
  const values = new Map<string, string>(
    Object.entries(options.values ?? {}).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );
  let handlers: KvAdapterHandlers | undefined;

  return {
    start: async (_keys, nextHandlers) => {
      handlers = nextHandlers;
      handlers.onConnection("connected");
    },
    read: async (key) => values.get(key),
    set: (key, raw) => {
      if (raw === undefined) values.delete(key);
      else values.set(key, raw);
      handlers?.onInvalidate(key);
    },
    close: async () => {
      handlers = undefined;
    },
  };
};
