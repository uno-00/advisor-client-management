import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';

/** Normalized API failure. Mirrors the Laravel error envelope defined in the API spec §5.1. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly errors: Record<string, string[]>;
  readonly rule?: string;
  readonly retryAfter?: number;
  /** Structured extras (e.g. the duplicate matches behind a 409). */
  readonly data?: unknown;

  constructor(init: { status: number; code: string; message: string; errors?: Record<string, string[]>; rule?: string; retryAfter?: number; data?: unknown }) {
    super(init.message);
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
    this.errors = init.errors ?? {};
    this.rule = init.rule;
    this.retryAfter = init.retryAfter;
    this.data = init.data;
  }

  get isValidation() {
    return this.status === 422 && Object.keys(this.errors).length > 0;
  }
}

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;

/** Pushes server-side field errors into React Hook Form. Returns true when at least one field error was applied. */
export function applyServerErrors<T extends FieldValues>(error: unknown, setError: UseFormSetError<T>): boolean {
  if (!isApiError(error) || !error.isValidation) return false;
  Object.entries(error.errors).forEach(([field, messages]) => {
    setError(field as Path<T>, { type: 'server', message: messages[0] });
  });
  return true;
}

/** A message that is always safe to show an end user. */
export function userMessage(error: unknown): string {
  if (isApiError(error)) {
    if (error.status >= 500) return 'Something went wrong on our side. Please try again.';
    if (error.status === 429) return 'Too many requests. Please wait a moment and try again.';
    return error.message;
  }
  return 'Something went wrong. Please try again.';
}
