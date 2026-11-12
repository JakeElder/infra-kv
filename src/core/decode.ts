import { Value } from "@sinclair/typebox/value";
import type { TSchema } from "@sinclair/typebox";
import { KvError } from "../errors";

export type DecodeResult =
  { ok: true; value: unknown } | { ok: false; error: KvError };

export const decodeRawValue = (
  schema: TSchema,
  raw: string,
  key: string,
): DecodeResult => {
  let document: unknown;
  try {
    document = JSON.parse(raw);
  } catch {
    return {
      ok: false,
      error: new KvError("INVALID_VALUE", {
        cause: new Error("invalid JSON"),
        key,
      }),
    };
  }
  try {
    return { ok: true, value: Value.Decode(schema, document) };
  } catch (error) {
    return {
      ok: false,
      error: new KvError("INVALID_VALUE", { cause: error, key }),
    };
  }
};
