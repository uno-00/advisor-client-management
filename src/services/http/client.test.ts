import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { http } from './client';
import { ApiError, applyServerErrors, isApiError, userMessage } from './errors';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

describe('http client', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sends credentials and parses JSON on GET', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: [1, 2] }));
    const res = await http.get<{ data: number[] }>('/clients', { query: { q: 'maria', page: 2, empty: '' } });
    expect(res.data).toEqual([1, 2]);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/clients?q=maria&page=2'); // empty params dropped
    expect(init.credentials).toBe('include');
  });

  it('fetches the CSRF cookie before a mutating request', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 })); // csrf-cookie
    fetchMock.mockResolvedValueOnce(json(201, { data: { id: '1' } }));
    await http.post('/clients', { first_name: 'A' });
    // First mutating request in this module: the Sanctum CSRF cookie must be requested before the POST.
    expect(fetchMock.mock.calls[0][0]).toBe('/sanctum/csrf-cookie');
    expect(fetchMock.mock.calls[1][0]).toBe('/api/v1/clients');
    const last = fetchMock.mock.calls.at(-1)!;
    expect(last[1].method).toBe('POST');
    expect(JSON.parse(last[1].body)).toEqual({ first_name: 'A' });
  });

  it('sends the Idempotency-Key header when given', async () => {
    fetchMock.mockResolvedValue(json(200, {}));
    await http.post('/email/messages/1/approve', {}, { idempotencyKey: 'abc-123' });
    expect(fetchMock.mock.calls.at(-1)![1].headers['Idempotency-Key']).toBe('abc-123');
  });

  it('normalizes validation errors', async () => {
    fetchMock.mockResolvedValue(json(422, { message: 'Invalid', code: 'validation_failed', errors: { email: ['Enter a valid email address.'] } }));
    const err = (await http.get('/x').catch((e) => e)) as ApiError;
    expect(isApiError(err)).toBe(true);
    expect(err.status).toBe(422);
    expect(err.isValidation).toBe(true);
    expect(err.errors.email[0]).toMatch(/valid email/);
  });

  it('reports Retry-After on 429', async () => {
    fetchMock.mockResolvedValue(json(429, { message: 'Slow down' }, { 'Retry-After': '30' }));
    const err = (await http.get('/x').catch((e) => e)) as ApiError;
    expect(err.retryAfter).toBe(30);
    expect(userMessage(err)).toMatch(/too many requests/i);
  });

  it('turns network failures into a friendly ApiError', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const err = (await http.get('/x').catch((e) => e)) as ApiError;
    expect(err.code).toBe('network_error');
    expect(err.status).toBe(0);
  });

  it('never leaks server internals for 5xx', () => {
    const err = new ApiError({ status: 500, code: 'server_error', message: 'SQLSTATE[...] stack trace' });
    expect(userMessage(err)).not.toMatch(/SQLSTATE/);
  });
});

describe('applyServerErrors', () => {
  it('maps field errors into the form and reports success', () => {
    const setError = vi.fn();
    const err = new ApiError({ status: 422, code: 'validation_failed', message: 'x', errors: { 'phones.0.value': ['Use a PH mobile number.'] } });
    expect(applyServerErrors(err, setError)).toBe(true);
    expect(setError).toHaveBeenCalledWith('phones.0.value', { type: 'server', message: 'Use a PH mobile number.' });
  });

  it('ignores non-validation errors', () => {
    expect(applyServerErrors(new Error('boom'), vi.fn())).toBe(false);
  });
});
