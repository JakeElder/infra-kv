import { Value } from "@sinclair/typebox/value";
import { KvError } from "../errors";
import type { KvKeyDefinitions, KvValue, KvValues } from "../types";
import { decodeRawValue } from "./decode";

export type ApplyResult<
  Definitions extends KvKeyDefinitions,
  Key extends keyof Definitions,
> =
  | {
      status: "initialized" | "changed";
      value: KvValue<Definitions, Key>;
      previousValue: KvValue<Definitions, Key> | undefined;
    }
  | {
      status: "unchanged";
      value: KvValue<Definitions, Key>;
      previousValue: KvValue<Definitions, Key>;
    }
  | { status: "invalid"; error: KvError };

/**
 * Validated current values and immutable snapshots for one key registry.
 */
export class KvStore<Definitions extends KvKeyDefinitions> {
  private readonly values = new Map<keyof Definitions, unknown>();

  constructor(private readonly definitions: Definitions) {
    for (const [key, definition] of Object.entries(definitions)) {
      if (key.length === 0 || key.includes(":")) {
        throw new KvError("INVALID_DEFINITION", { key });
      }
      if (definition.defaultValue !== undefined) {
        if (!Value.Check(definition.schema, definition.defaultValue)) {
          throw new KvError("INVALID_DEFINITION", { key });
        }
      }
    }
  }

  /**
   * Apply raw JSON and return its validated transition or validation failure.
   */
  apply<Key extends keyof Definitions>(
    key: Key,
    raw: string | undefined,
  ): ApplyResult<Definitions, Key> {
    const definition = this.definitions[key];
    let next: unknown;
    if (raw === undefined && definition.defaultValue === undefined) {
      next = undefined;
    } else if (raw === undefined) {
      next = Value.Clone(definition.defaultValue);
    } else {
      const decoded = decodeRawValue(definition.schema, raw, String(key));
      if (!decoded.ok) return { status: "invalid", error: decoded.error };
      next = decoded.value;
    }

    const hadPrevious = this.values.has(key);
    const previous = this.values.get(key) as
      KvValue<Definitions, Key> | undefined;
    if (hadPrevious && Value.Equal(previous, next)) {
      return {
        status: "unchanged",
        value: Value.Clone(previous as KvValue<Definitions, Key>),
        previousValue: Value.Clone(previous as KvValue<Definitions, Key>),
      };
    }

    this.values.set(key, next);
    return {
      status: hadPrevious ? "changed" : "initialized",
      value: Value.Clone(next) as KvValue<Definitions, Key>,
      previousValue: previous === undefined ? undefined : Value.Clone(previous),
    };
  }

  /** Return immutable snapshots of every registered key. */
  getAll(): KvValues<Definitions> {
    const keys = Object.keys(this.definitions) as (keyof Definitions)[];
    return Object.fromEntries(
      keys.map((key) => [key, this.get(key)]),
    ) as KvValues<Definitions>;
  }

  /**
   * Return an immutable snapshot. @throws NOT_STARTED before initialization.
   */
  get<Key extends keyof Definitions>(key: Key): KvValue<Definitions, Key> {
    if (!this.values.has(key)) {
      throw new KvError("NOT_STARTED", { key: String(key) });
    }
    return Value.Clone(this.values.get(key) as KvValue<Definitions, Key>);
  }
}
