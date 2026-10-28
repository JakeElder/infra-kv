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
  get<Key extends keyof Definitions>(
    key: Key,
  ): RuntimeConfigValue<Definitions, Key>;
  subscribe(key: keyof Definitions, listener: () => void): () => void;
  hydrate(values: PartialValues<Definitions>): void;
  connect(endpoint: string): () => void;
};

const createBrowserStore = <Definitions extends RuntimeConfigKeyDefinitions>(
  definitions: Definitions,
  initialValues: RuntimeConfigValues<Definitions>,
): BrowserStore<Definitions> => {
  const values: Record<string, unknown> = {};
  const listeners = new Map<string, Set<() => void>>();

  const hydrate = (update: Record<string, unknown>): void => {
    for (const [name, candidate] of Object.entries(update)) {
      if (!Object.hasOwn(definitions, name)) continue;
      if (!Value.Check(definitions[name].schema, candidate)) continue;
      if (Object.is(values[name], candidate)) continue;
      values[name] = Value.Clone(candidate);
      for (const listener of listeners.get(name) ?? []) listener();
    }
  };

  hydrate(initialValues as Record<string, unknown>);

  return {
    get: (key) =>
      values[String(key)] as RuntimeConfigValue<Definitions, typeof key>,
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
 * Create a typed provider and key-selecting hook from shared app schemas.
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

  const useRuntimeConfig = <Key extends keyof Definitions>(
    key: Key,
  ): RuntimeConfigValue<Definitions, Key> => {
    const store = useContext(Context);
    if (!store) {
      throw new Error("useRuntimeConfig requires RuntimeConfigProvider");
    }
    const subscribe = useCallback(
      (listener: () => void) => store.subscribe(key, listener),
      [store, key],
    );
    const getSnapshot = useCallback(() => store.get(key), [store, key]);
    return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  };

  return { RuntimeConfigProvider, useRuntimeConfig };
};
