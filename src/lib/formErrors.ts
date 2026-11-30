import { isApiError } from '@/services/http/errors';

/** Server validation errors as `{ field: firstMessage }`, or null when the error is not a validation error. */
export function toFieldErrors(e: unknown): Record<string, string> | null {
  if (!isApiError(e) || !e.isValidation) return null;
  return Object.fromEntries(Object.entries(e.errors).map(([k, v]) => [k, v[0]]));
}
