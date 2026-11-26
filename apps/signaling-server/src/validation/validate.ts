import type { z } from 'zod';

/** Result of validating an untrusted socket payload. */
export type Validated<T> = { ok: true; data: T } | { ok: false };

/**
 * Parses an untrusted payload. Validation errors are deliberately *not*
 * echoed back to the client: the caller only learns `INVALID_PAYLOAD`.
 */
export function validate<S extends z.ZodType>(schema: S, payload: unknown): Validated<z.output<S>> {
  const result = schema.safeParse(payload);
  return result.success ? { ok: true, data: result.data } : { ok: false };
}

/** Rough serialized size of a payload, used to reject oversize messages early. */
export function approximateSize(payload: unknown): number {
  try {
    return JSON.stringify(payload)?.length ?? 0;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}
