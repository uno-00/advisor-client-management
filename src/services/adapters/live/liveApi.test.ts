import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isApiError } from '@/services/http/errors';
import { liveApi } from './index';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** The live adapters call the Laravel API and unwrap its `{ data, meta }` envelope; the screens see the same shapes as in mock mode. */
describe('live API adapters', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    // csrf-cookie (and any other call without a queued response) answers 204
    fetchMock.mockImplementation(async () => new Response(null, { status: 204 }));
  });
  afterEach(() => vi.unstubAllGlobals());

  const lastCall = () => fetchMock.mock.calls.filter(([url]) => url !== '/sanctum/csrf-cookie').at(-1)!;

  it('unwraps lists and keeps pagination meta', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: [{ id: '1', fullName: 'Rosa Lim' }], meta: { page: 2, perPage: 10, total: 11, lastPage: 2 } }));
    const page = await liveApi.clients.list({ q: 'rosa', page: 2, perPage: 10, showArchived: false });
    expect(page.data[0].fullName).toBe('Rosa Lim');
    expect(page.meta.total).toBe(11);
    expect(lastCall()[0]).toBe('/api/v1/clients?q=rosa&page=2&perPage=10&showArchived=false');
  });

  it('returns null from me() when nobody is signed in', async () => {
    fetchMock.mockResolvedValueOnce(json(401, { message: 'Unauthenticated.', code: 'unauthenticated' }));
    await expect(liveApi.auth.me()).resolves.toBeNull();
  });

  it('passes the duplicate matches of a 409 through to the form', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === '/sanctum/csrf-cookie' ? new Response(null, { status: 204 }) : json(409, { message: 'This looks like an existing client: Rosa Lim.', code: 'duplicate', rule: 'BR-CLI-03', data: [{ id: '7', fullName: 'Rosa Lim' }] }),
    );
    const err = await liveApi.clients.create({ firstName: 'Rosa', lastName: 'Lim' } as never).catch((e) => e);
    expect(isApiError(err) && err.code).toBe('duplicate');
    expect(err.data).toEqual([{ id: '7', fullName: 'Rosa Lim' }]);
    expect(JSON.parse(lastCall()[1].body).allowDuplicate).toBe(false);
  });

  it('sends approval-only actions to their own endpoints', async () => {
    await liveApi.email.approve('12', { scheduledFor: '2030-01-01' });
    expect(lastCall()[0]).toBe('/api/v1/email/drafts/12/approve');
    await liveApi.clientUpdates.send('5', { confirmed: true });
    expect(lastCall()[0]).toBe('/api/v1/client-updates/5/send');
    expect(JSON.parse(lastCall()[1].body)).toEqual({ confirmed: true });
  });

  it('reads and refreshes the PRULink Peso fund prices', async () => {
    fetchMock.mockImplementation(async (url: string) => (url === '/sanctum/csrf-cookie' ? new Response(null, { status: 204 }) : json(200, { data: { dates: ['2026-11-24', '2026-11-25'], groups: [{ riskClass: 'Aggressive', funds: [{ fundName: 'PRULink Equity Fund', previousPrice: 1.56609, latestPrice: 1.57447, dailyChangePct: 0.54 }] }], ok: true, sourceUrl: 'x' } })));
    const o = await liveApi.fundPrices.overview();
    expect(lastCall()[0]).toBe('/api/v1/fund-prices');
    expect(o.groups[0].funds[0].latestPrice).toBe(1.57447);
    await liveApi.fundPrices.refresh();
    expect(lastCall()[0]).toBe('/api/v1/fund-prices/refresh');
    expect(lastCall()[1].method).toBe('POST');
  });

  it('maps password errors onto the settings form fields', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === '/sanctum/csrf-cookie' ? new Response(null, { status: 204 }) : json(422, { message: 'The given data was invalid.', code: 'validation_failed', errors: { current_password: ['Your current password is incorrect.'], password: ['Too short.'] } }),
    );
    const err = await liveApi.settings.changePassword({ current: 'x', next: 'y' }).catch((e) => e);
    expect(err.errors).toEqual({ current: ['Your current password is incorrect.'], next: ['Too short.'] });
    expect(JSON.parse(lastCall()[1].body)).toEqual({ current_password: 'x', password: 'y', password_confirmation: 'y' });
  });
});
