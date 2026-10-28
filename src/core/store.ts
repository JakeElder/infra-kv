import { Value } from "@sinclair/typebox/value";
import { RuntimeConfigError } from "../errors";
import type {
  RuntimeConfigKeyDefinitions,
  RuntimeConfigValue,
  RuntimeConfigValues,
} from "../types";
import { decodeRawValue } from "./decode";

export type ApplyResult<
  Definitions extends RuntimeConfigKeyDefinitions,
  Key extends keyof Definitions,
> =
  | {
      status: "initialized" | "changed";
      value: RuntimeConfigValue<Definitions, Key>;
      previousValue: RuntimeConfigValue<Definitions, Key> | undefined;
    }
  | {
      status: "unchanged";
      value: RuntimeConfigValue<Definitions, Key>;
      previousValue: RuntimeConfigValue<Definitions, Key>;
    }
  | { status: "invalid"; error: RuntimeConfigError };

/**
 * Validated current values and immutable snapshots for one key registry.
 */
export class ConfigStore<Definitions extends RuntimeConfigKeyDefinitions> {
  private readonly values = new Map<keyof Definitions, unknown>();

  constructor(private readonly definitions: Definitions) {
    for (const [key, definition] of Object.entries(definitions)) {
      if (key.length === 0 || key.includes(":")) {
        throw new RuntimeConfigError("INVALID_DEFINITION", { key });
      }
      if (!Value.Check(definition.schema, definition.defaultValue)) {
        throw new RuntimeConfigError("INVALID_DEFINITION", { key });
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
    if (raw === undefined) {
      next = Value.Clone(definition.defaultValue);
    } else {
      const decoded = decodeRawValue(definition.schema, raw, String(key));
      if (!decoded.ok) return { status: "invalid", error: decoded.error };
      next = decoded.value;
    }

    const hadPrevious = this.values.has(key);
    const previous = this.values.get(key) as
      RuntimeConfigValue<Definitions, Key> | undefined;
    if (hadPrevious && Value.Equal(previous, next)) {
      return {
        status: "unchanged",
        value: Value.Clone(previous as RuntimeConfigValue<Definitions, Key>),
        previousValue: Value.Clone(
          previous as RuntimeConfigValue<Definitions, Key>,
        ),
      };
    }

    this.values.set(key, next);
    return {
      status: hadPrevious ? "changed" : "initialized",
      value: Value.Clone(next as RuntimeConfigValue<Definitions, Key>),
      previousValue: previous === undefined ? undefined : Value.Clone(previous),
    };
  }

  /** Return immutable snapshots of every registered key. */
  getAll(): RuntimeConfigValues<Definitions> {
    const keys = Object.keys(this.definitions) as (keyof Definitions)[];
    return Object.fromEntries(
      keys.map((key) => [key, this.get(key)]),
    ) as RuntimeConfigValues<Definitions>;
  }

  /**
   * Return an immutable snapshot. @throws NOT_STARTED before initialization.
   */
  get<Key extends keyof Definitions>(
    key: Key,
  ): RuntimeConfigValue<Definitions, Key> {
    if (!this.values.has(key)) {
      throw new RuntimeConfigError("NOT_STARTED", { key: String(key) });
    }
    return Value.Clone(
      this.values.get(key) as RuntimeConfigValue<Definitions, Key>,
    );
  }
}
