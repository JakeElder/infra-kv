import { Value } from "@sinclair/typebox/value";
import type { TSchema } from "@sinclair/typebox";
import { RuntimeConfigError } from "../errors";

export type DecodeResult =
  { ok: true; value: unknown } | { ok: false; error: RuntimeConfigError };

export const decodeRawValue = (
  schema: TSchema,
  raw: string,
  key: string,
): DecodeResult => {
  try {
    const document = JSON.parse(raw) as unknown;
    return { ok: true, value: Value.Decode(schema, document) };
  } catch (error) {
    return {
      ok: false,
      error: new RuntimeConfigError("INVALID_VALUE", { cause: error, key }),
    };
  }
};
