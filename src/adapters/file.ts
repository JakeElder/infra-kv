import { watch, type FSWatcher } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, basename } from "node:path";
import { clearTimeout, setTimeout } from "node:timers";
import { RuntimeConfigError } from "../errors";
import type {
  RuntimeConfigAdapter,
  RuntimeConfigAdapterHandlers,
} from "../types";

/** Create a local JSON-file adapter that watches the parent for atomic replacements. */
export const createFileAdapter = (options: {
  path: string;
  debounceMs?: number;
}): RuntimeConfigAdapter => {
  const debounceMs = options.debounceMs ?? 25;
  const parent = dirname(options.path);
  const filename = basename(options.path);
  let watcher: FSWatcher | undefined;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let keys: readonly string[] = [];
  let closed = false;
  let loadedDocument = false;

  return {
    start: async (nextKeys, handlers: RuntimeConfigAdapterHandlers) => {
      closed = false;
      keys = nextKeys;
      await mkdir(parent, { recursive: true });
      watcher = watch(parent, (_event, changed) => {
        if (closed || (changed !== null && changed !== filename)) return;
        if (debounce) clearTimeout(debounce);
        debounce = setTimeout(() => {
          debounce = undefined;
          for (const key of keys) handlers.onInvalidate(key);
        }, debounceMs);
      });
      watcher.on("error", (error) => {
        if (!closed) handlers.onConnection("disconnected", error);
      });
      handlers.onConnection("connected");
    },
    read: async (key) => {
      let text: string;
      try {
        text = await readFile(options.path, "utf8");
      } catch (error) {
        if (
          (error as NodeJS.ErrnoException).code === "ENOENT" &&
          !loadedDocument
        ) {
          return undefined;
        }
        throw new RuntimeConfigError("ADAPTER_FAILURE", { cause: error, key });
      }

      let document: unknown;
      try {
        document = JSON.parse(text);
      } catch {
        throw new RuntimeConfigError("INVALID_DOCUMENT", {
          cause: new Error("invalid JSON"),
          key,
        });
      }
      if (
        document === null ||
        typeof document !== "object" ||
        Array.isArray(document)
      ) {
        throw new RuntimeConfigError("INVALID_DOCUMENT", { key });
      }
      loadedDocument = true;
      if (!Object.hasOwn(document, key)) return undefined;
      return JSON.stringify((document as Record<string, unknown>)[key]);
    },
    close: async () => {
      closed = true;
      if (debounce) clearTimeout(debounce);
      debounce = undefined;
      watcher?.close();
      watcher = undefined;
    },
  };
};
