export const RuntimeConfigErrorCode = {
  HYDRATE_FAILED: "HYDRATE_FAILED",
  INVALID_VALUE: "INVALID_VALUE",
  INVALID_DOCUMENT: "INVALID_DOCUMENT",
  INVALID_DEFINITION: "INVALID_DEFINITION",
  INVALID_NAMESPACE: "INVALID_NAMESPACE",
  ADAPTER_FAILURE: "ADAPTER_FAILURE",
  NOT_STARTED: "NOT_STARTED",
  CLOSED: "CLOSED",
} as const;

export type RuntimeConfigErrorCode =
  (typeof RuntimeConfigErrorCode)[keyof typeof RuntimeConfigErrorCode];

/**
 * Machine-readable failure with an optional logical key and causal context.
 */
export class RuntimeConfigError extends Error {
  /** @param options - optional cause and key; raw configuration values are excluded. */
  constructor(
    readonly code: RuntimeConfigErrorCode,
    options: { cause?: unknown; key?: string } = {},
  ) {
    super(
      code,
      options.cause === undefined ? undefined : { cause: options.cause },
    );
    this.name = "RuntimeConfigError";
    this.key = options.key;
  }

  readonly key?: string;
}

/** Format an error and its causal chain without including raw configuration values. */
export const errorCause = (error: unknown): string => {
  if (!(error instanceof Error)) return String(error);
  if (error.cause === undefined) return error.message;
  return `${error.message}: ${errorCause(error.cause)}`;
};
