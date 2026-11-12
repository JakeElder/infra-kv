import { KvStore } from "./core/store";
import { CoalescedTask } from "./core/coalesce";
import { KvError } from "./errors";
import { causeFields, createEventCatalog, emit, silentLogger } from "./events";
import type { KvEventCatalog } from "./events";
import type {
  KvAdapter,
  KvChange,
  KvClient,
  KvKeyDefinitions,
  KvLogger,
  KvValue,
  KvWatchHandle,
  KvWatcher,
} from "./types";
type StoredWatcher = (change: {
  value: unknown;
  previousValue: unknown;
}) => void;

/**
 * Typed client lifecycle over hydrated state, watchers, and backend resync.
 */
class Client<
  Definitions extends KvKeyDefinitions,
> implements KvClient<Definitions> {
  private readonly store: KvStore<Definitions>;
  private readonly log: KvLogger;
  private readonly keys: (keyof Definitions)[];
  private readonly keysByName: Map<string, keyof Definitions>;
  private readonly refreshers = new Map<keyof Definitions, CoalescedTask>();
  private readonly watchers = new Map<keyof Definitions, Set<StoredWatcher>>();
  private status: "new" | "starting" | "running" | "closed" = "new";
  private startPromise: Promise<void> | undefined;

  constructor(
    private readonly adapter: KvAdapter,
    private readonly definitions: Definitions,
    log: KvLogger | undefined,
    private readonly catalog: KvEventCatalog,
  ) {
    this.store = new KvStore(definitions);
    this.log = log ?? silentLogger;
    this.keys = Object.keys(definitions) as (keyof Definitions)[];
    this.keysByName = new Map(this.keys.map((key) => [String(key), key]));
    for (const key of this.keys) {
      this.refreshers.set(key, new CoalescedTask(() => this.refreshOnce(key)));
    }
  }

  start = (): Promise<void> => {
    if (this.status === "closed") {
      return Promise.reject(new KvError("CLOSED"));
    }
    if (this.status === "running") return Promise.resolve();
    if (this.startPromise) return this.startPromise;

    this.status = "starting";
    this.startPromise = this.bootstrap();
    return this.startPromise;
  };

  get(): { readonly [Key in keyof Definitions]: KvValue<Definitions, Key> };
  get<Key extends keyof Definitions>(key: Key): KvValue<Definitions, Key>;
  get<Key extends keyof Definitions>(
    key?: Key,
  ):
    | { readonly [Key in keyof Definitions]: KvValue<Definitions, Key> }
    | KvValue<Definitions, Key> {
    if (this.status === "closed") throw new KvError("CLOSED");
    if (this.status !== "running") {
      throw new KvError(
        "NOT_STARTED",
        key === undefined ? {} : { key: String(key) },
      );
    }
    return key === undefined ? this.store.getAll() : this.store.get(key);
  }

  watch = <Key extends keyof Definitions>(
    key: Key,
    watcher: KvWatcher<Definitions, Key>,
  ): KvWatchHandle => {
    if (this.status === "closed") throw new KvError("CLOSED");
    if (!this.keysByName.has(String(key))) {
      throw new KvError("INVALID_DEFINITION", { key: String(key) });
    }
    const stored = watcher as unknown as StoredWatcher;
    const watchers = this.watchers.get(key) ?? new Set<StoredWatcher>();
    watchers.add(stored);
    this.watchers.set(key, watchers);
    if (this.status === "running") this.notifyOne(key, stored);
    return {
      unwatch: async () => {
        watchers.delete(stored);
      },
    };
  };

  close = async (): Promise<void> => {
    if (this.status === "closed") return;
    this.status = "closed";
    this.watchers.clear();
    try {
      await this.adapter.close();
    } catch {
      // Adapter close is best-effort during teardown.
    }
  };

  private readonly bootstrap = async (): Promise<void> => {
    try {
      await this.adapter.start(this.keys.map(String), {
        onInvalidate: (name) => {
          const key = this.keysByName.get(name);
          if (key !== undefined) this.requestRefresh(key);
        },
        onResync: () => {
          void Promise.all(
            this.keys.map((key) => this.refreshers.get(key)!.request()),
          ).catch(() => {});
        },
        onConnection: (state, error) => {
          if (this.status === "closed") return;
          if (state === "connected") {
            emit(this.log, this.catalog, "connection.connected", {});
          } else if (state === "reconnected") {
            emit(this.log, this.catalog, "connection.reconnected", {});
          } else {
            emit(this.log, this.catalog, "connection.disconnected", {
              cause: error instanceof Error ? error.message : String(error),
            });
          }
        },
      });
      await Promise.all(
        this.keys.map((key) => this.refreshers.get(key)!.request()),
      );
      if (this.status !== "starting") return;
      this.status = "running";
      for (const [key, watchers] of this.watchers) {
        for (const watcher of watchers) this.notifyOne(key, watcher);
      }
    } catch (error) {
      await this.close();
      throw new KvError("HYDRATE_FAILED", { cause: error });
    }
  };

  private readonly requestRefresh = (key: keyof Definitions): void => {
    if (this.status === "closed") return;
    void this.refreshers
      .get(key)!
      .request()
      .catch((error) => {
        emit(this.log, this.catalog, "refresh.failed", {
          key: String(key),
          ...causeFields(error),
        });
      });
  };

  private readonly refreshOnce = async (
    key: keyof Definitions,
  ): Promise<void> => {
    let raw: string | undefined;
    try {
      raw = await this.adapter.read(String(key));
    } catch (error) {
      if (this.status === "starting") throw error;
      emit(this.log, this.catalog, "refresh.failed", {
        key: String(key),
        ...causeFields(error),
      });
      return;
    }

    const result = this.store.apply(key, raw);
    if (result.status === "invalid") {
      if (this.status === "starting") throw result.error;
      emit(this.log, this.catalog, "value.invalid", {
        key: String(key),
        ...causeFields(result.error),
      });
      return;
    }
    if (this.status !== "running" || result.status === "unchanged") return;

    emit(this.log, this.catalog, "value.changed", {
      key: String(key),
    });
    const watchers = this.watchers.get(key);
    if (!watchers) return;
    for (const watcher of watchers) {
      this.callWatcher(key, watcher, {
        value: result.value,
        previousValue: result.previousValue,
      });
    }
  };

  private readonly notifyOne = (
    key: keyof Definitions,
    watcher: StoredWatcher,
  ): void => {
    this.callWatcher(key, watcher, {
      value: this.store.get(key),
      previousValue: undefined,
    });
  };

  private readonly callWatcher = <Key extends keyof Definitions>(
    key: Key,
    watcher: StoredWatcher,
    change: KvChange<Definitions, Key>,
  ): void => {
    try {
      watcher(change);
    } catch (error) {
      emit(this.log, this.catalog, "watcher.failed", {
        key: String(key),
        ...causeFields(error),
      });
    }
  };
}

/**
 * Create an independent typed client; start before get and close on teardown.
 */
export const createKvClient = <
  const Definitions extends KvKeyDefinitions,
>(options: {
  adapter: KvAdapter;
  keys: Definitions;
  log?: KvLogger;
  /** Message noun for log lines; defaults to "kv". */
  events?: { name: string };
}): KvClient<Definitions> => {
  const events = options.events ?? { name: "kv" };
  return new Client(
    options.adapter,
    options.keys,
    options.log,
    createEventCatalog(events.name),
  );
};
