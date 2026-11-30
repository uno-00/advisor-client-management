// Thin fetch wrapper for the Laravel API (used by live adapters in Stage B).
// Handles: base URL, cookie credentials, Sanctum CSRF, JSON, error normalization, one CSRF retry on 419.
import { env } from '@/config/env';
import { ApiError } from './errors';

export type Query = Record<string, string | number | boolean | null | undefined | string[]>;

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Required for approve/commit style endpoints (API spec §5.1). */
  idempotencyKey?: string;
}

type UnauthorizedHandler = () => void;
let onUnauthorized: UnauthorizedHandler | null = null;
export const setUnauthorizedHandler = (h: UnauthorizedHandler | null) => {
  onUnauthorized = h;
};

function readCookie(name: string): string | null {
  const match = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.split('=')[1]) : null;
}

function buildUrl(path: string, query?: Query): string {
  const url = `${env.apiBaseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  if (!query) return url;
  const params = new URLSearchParams();
  Object.entries(query).forEach(([k, v]) => {
    if (v === undefined || v === null || v === '') return;
    if (Array.isArray(v)) v.forEach((item) => params.append(`${k}[]`, item));
    else params.set(k, String(v));
  });
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

let csrfReady = false;
async function ensureCsrf(force = false) {
  if (csrfReady && !force) return;
  // Sanctum's csrf route lives outside /api/v1.
  await fetch('/sanctum/csrf-cookie', { credentials: 'include' });
  csrfReady = true;
}

async function toApiError(res: Response): Promise<ApiError> {
  let payload: { message?: string; code?: string; errors?: Record<string, string[]>; rule?: string; data?: unknown } = {};
  try {
    payload = await res.json();
  } catch {
    /* non-JSON error body */
  }
  const retry = res.headers.get('Retry-After');
  return new ApiError({
    status: res.status,
    code: payload.code ?? (res.status === 401 ? 'unauthenticated' : res.status === 422 ? 'validation_failed' : 'server_error'),
    message: payload.message ?? res.statusText ?? 'Request failed',
    errors: payload.errors,
    rule: payload.rule,
    data: payload.data,
    retryAfter: retry ? Number(retry) : undefined,
  });
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

async function send<T>(method: string, path: string, opts: RequestOptions = {}, retried = false): Promise<T> {
  if (MUTATING.has(method)) await ensureCsrf();

  const headers: Record<string, string> = { Accept: 'application/json', ...opts.headers };
  if (opts.body !== undefined && !(opts.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const xsrf = readCookie('XSRF-TOKEN');
  if (xsrf && MUTATING.has(method)) headers['X-XSRF-TOKEN'] = xsrf;
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;

  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method,
      credentials: 'include',
      headers,
      signal: opts.signal,
      body: opts.body === undefined ? undefined : opts.body instanceof FormData ? opts.body : JSON.stringify(opts.body),
    });
  } catch (cause) {
    if ((cause as Error).name === 'AbortError') throw cause;
    throw new ApiError({ status: 0, code: 'network_error', message: 'Cannot reach the server. Check your connection.' });
  }

  if (res.status === 419 && !retried) {
    await ensureCsrf(true);
    return send<T>(method, path, opts, true);
  }
  if (res.status === 401) onUnauthorized?.();
  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const http = {
  get: <T>(path: string, opts?: RequestOptions) => send<T>('GET', path, opts),
  post: <T>(path: string, body?: unknown, opts?: RequestOptions) => send<T>('POST', path, { ...opts, body }),
  put: <T>(path: string, body?: unknown, opts?: RequestOptions) => send<T>('PUT', path, { ...opts, body }),
  patch: <T>(path: string, body?: unknown, opts?: RequestOptions) => send<T>('PATCH', path, { ...opts, body }),
  delete: <T>(path: string, opts?: RequestOptions) => send<T>('DELETE', path, opts),
};
