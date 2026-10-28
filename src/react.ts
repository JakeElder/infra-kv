"use client";

import { Value } from "@sinclair/typebox/value";
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type {
  RuntimeConfigKeyDefinitions,
  RuntimeConfigValue,
  RuntimeConfigValues,
} from "./types";

export type { RuntimeConfigValues } from "./types";

type PartialValues<Definitions extends RuntimeConfigKeyDefinitions> = Partial<
  RuntimeConfigValues<Definitions>
>;

type BrowserStore<Definitions extends RuntimeConfigKeyDefinitions> = {
  getAll(): RuntimeConfigValues<Definitions>;
  get<Key extends keyof Definitions>(
    key: Key,
  ): RuntimeConfigValue<Definitions, Key>;
  subscribeAll(listener: () => void): () => void;
  subscribe(key: keyof Definitions, listener: () => void): () => void;
  hydrate(values: PartialValues<Definitions>): void;
  connect(endpoint: string): () => void;
};

const createBrowserStore = <Definitions extends RuntimeConfigKeyDefinitions>(
  definitions: Definitions,
  initialValues: RuntimeConfigValues<Definitions>,
): BrowserStore<Definitions> => {
  const values: Record<string, unknown> = {};
  let snapshot: RuntimeConfigValues<Definitions>;
  const listeners = new Map<string, Set<() => void>>();
  const snapshotListeners = new Set<() => void>();

  const hydrate = (update: Record<string, unknown>): void => {
    let changed = false;
    for (const [name, candidate] of Object.entries(update)) {
      if (!Object.hasOwn(definitions, name)) continue;
      if (!Value.Check(definitions[name].schema, candidate)) continue;
      if (Object.is(values[name], candidate)) continue;
      values[name] = Value.Clone(candidate);
      changed = true;
      for (const listener of listeners.get(name) ?? []) listener();
    }
    if (!changed) return;
    snapshot = Object.freeze({ ...values }) as RuntimeConfigValues<Definitions>;
    for (const listener of snapshotListeners) listener();
  };

  hydrate(initialValues as Record<string, unknown>);

  return {
    getAll: () => snapshot,
    get: (key) =>
      values[String(key)] as RuntimeConfigValue<Definitions, typeof key>,
    subscribeAll: (listener) => {
      snapshotListeners.add(listener);
      return () => snapshotListeners.delete(listener);
    },
    subscribe: (key, listener) => {
      const name = String(key);
      const entries = listeners.get(name) ?? new Set<() => void>();
      entries.add(listener);
      listeners.set(name, entries);
      return () => entries.delete(listener);
    },
    hydrate: (update) => hydrate(update as unknown as Record<string, unknown>),
    connect: (endpoint) => {
      const source = new EventSource(endpoint);
      source.onmessage = (event) => {
        try {
          const update: unknown = JSON.parse(event.data);
          if (
            typeof update !== "object" ||
            update === null ||
            Array.isArray(update)
          ) {
            return;
          }
          hydrate(update as Record<string, unknown>);
        } catch {
          // Invalid event payloads do not replace the last known good values.
        }
      };
      return () => {
        source.onmessage = null;
        source.close();
      };
    },
  };
};

/**
 * Create a typed provider plus keyed and full-snapshot hooks from app schemas.
 */
export const createReactRuntimeConfig = <
  const Definitions extends RuntimeConfigKeyDefinitions,
>(
  definitions: Definitions,
) => {
  const Context = createContext<BrowserStore<Definitions> | null>(null);

  const RuntimeConfigProvider = ({
    initialValues,
    endpoint,
    children,
  }: {
    initialValues: RuntimeConfigValues<Definitions>;
    endpoint?: string;
    children?: ReactNode;
  }) => {
    const [store] = useState(() =>
      createBrowserStore(definitions, initialValues),
    );

    useEffect(() => {
      store.hydrate(initialValues);
    }, [store, initialValues]);

    useEffect(() => {
      if (endpoint) return store.connect(endpoint);
    }, [store, endpoint]);

    return createElement(Context.Provider, { value: store }, children);
  };

  function useRuntimeConfig(): RuntimeConfigValues<Definitions>;
  function useRuntimeConfig<Key extends keyof Definitions>(
    key: Key,
  ): RuntimeConfigValue<Definitions, Key>;
  function useRuntimeConfig(key?: keyof Definitions) {
    const store = useContext(Context);
    if (!store) {
      throw new Error("useRuntimeConfig requires RuntimeConfigProvider");
    }
    const subscribe = useCallback(
      (listener: () => void) =>
        key === undefined
          ? store.subscribeAll(listener)
          : store.subscribe(key, listener),
      [store, key],
    );
    const getSnapshot = useCallback(
      () => (key === undefined ? store.getAll() : store.get(key)),
      [store, key],
    );
    return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  }

  return { RuntimeConfigProvider, useRuntimeConfig };
};
