import { beforeEach, describe, expect, it } from 'vitest';
import { setClock, dayOffset } from '@/lib/manila';
import { ApiError } from '@/services/http/errors';
import type { PolicyInput } from '@/types/policies';
import { mockApi } from './index';
import { getState, resetStore } from './store';

const api = mockApi.policies;

beforeEach(() => {
  setClock(() => new Date('2026-11-26T02:00:00Z'));
  resetStore();
});

const activeOwner = () => getState().clients.find((c) => c.status === 'active' && !c.archivedAt)!;

const base = (over: Partial<PolicyInput> = {}): PolicyInput => ({
  ownerId: activeOwner().id,
  policyNumber: 'zz-9001',
  productName: 'Whole Life Protect',
  productType: 'life',
  status: 'in_force',
  issueDate: dayOffset(0),
  premiumCents: 2_500_00,
  mode: 'monthly',
  paymentMethod: 'auto_debit',
  insured: { name: 'Test Insured', relationship: 'self' },
  beneficiaries: [],
  ...over,
});

const fails = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error('expected the call to fail');
};

describe('list', () => {
  it('paginates with a correct total and filters by status and search', async () => {
    const total = getState().policies.length;
    const page = await api.list({ perPage: 10 });
    expect(page.meta.total).toBe(total);
    expect(page.data).toHaveLength(10);

    const lapsed = await api.list({ status: 'lapsed', perPage: 100 });
    expect(lapsed.data.length).toBeGreaterThan(0);
    expect(lapsed.data.every((r) => r.status === 'lapsed')).toBe(true);

    const target = getState().policies[7];
    const hit = await api.list({ q: target.policyNumber.toLowerCase() });
    expect(hit.data.map((r) => r.id)).toContain(target.id);
  });

  it('can show only policies with an overdue premium', async () => {
    const r = await api.list({ overdueOnly: true, perPage: 100 });
    expect(r.data.length).toBeGreaterThan(0);
    expect(r.data.every((x) => x.overdueCount > 0)).toBe(true);
  });
});

describe('create (BR-POL-02, BR-POL-07)', () => {
  it('registers a policy, normalizes the number, logs history and schedules the next premium', async () => {
    const { id } = await api.create(base());
    const d = await api.get(id);
    expect(d.policyNumber).toBe('ZZ-9001');
    expect(d.status).toBe('in_force');
    expect(d.history[0].message).toBe('Policy registered');
    expect(d.installments.length).toBeGreaterThan(0);
    expect(d.installments.every((i) => i.status === 'not_yet_due' || i.status === 'overdue')).toBe(true);
    expect(d.installments.some((i) => i.overdue)).toBe(false); // nothing back-filled as overdue
  });

  it('blocks a duplicate policy number, ignoring case', async () => {
    const existing = getState().policies[0].policyNumber;
    const e = await fails(api.create(base({ policyNumber: existing.toLowerCase() })));
    expect(e.status).toBe(422);
    expect(e.errors.policyNumber[0]).toMatch(/already registered/);
  });

  it('rejects prospects and unknown owners', async () => {
    const prospect = getState().clients.find((c) => c.status === 'prospect')!;
    expect((await fails(api.create(base({ ownerId: prospect.id })))).errors.ownerId[0]).toMatch(/Convert/);
    expect((await fails(api.create(base({ ownerId: 'nope' })))).errors.ownerId).toBeTruthy();
  });

  it('validates premium, dates and the policy number format', async () => {
    const e = await fails(api.create(base({ policyNumber: '!', premiumCents: 50, issueDate: dayOffset(200) })));
    expect(Object.keys(e.errors)).toEqual(expect.arrayContaining(['policyNumber', 'premiumCents', 'issueDate']));
  });

  it('requires beneficiary shares to total exactly 100%', async () => {
    const bad = await fails(api.create(base({ beneficiaries: [{ name: 'Ana Cruz', relationship: 'spouse', percent: 60 }] })));
    expect(bad.errors.beneficiaries[0]).toMatch(/exactly 100/);
    const { id } = await api.create(base({ beneficiaries: [{ name: 'Ana Cruz', relationship: 'spouse', percent: 60 }, { name: 'Leo Cruz', relationship: 'child', percent: 40 }] }));
    expect((await api.get(id)).beneficiaries).toHaveLength(2);
  });

  it('a Pending policy has no schedule until it is put in force', async () => {
    const { id } = await api.create(base({ status: 'pending' }));
    expect((await api.get(id)).installments).toHaveLength(0);
    await api.changeStatus(id, { status: 'in_force' });
    expect((await api.get(id)).installments.length).toBeGreaterThan(0);
  });

  it('raises the dashboard Active Policies count', async () => {
    const before = (await mockApi.dashboard.summary()).activePolicies.value;
    await api.create(base());
    const after = (await mockApi.dashboard.summary()).activePolicies.value;
    expect(after).toBe(before + 1);
  });
});

describe('update', () => {
  it('keeps its own number but blocks taking another policy’s number', async () => {
    const [a, b] = getState().policies;
    const input = base({ ownerId: a.ownerId, policyNumber: a.policyNumber });
    await expect(api.update(a.id, input)).resolves.toEqual({ id: a.id });
    const e = await fails(api.update(a.id, { ...input, policyNumber: b.policyNumber }));
    expect(e.errors.policyNumber[0]).toMatch(/already registered/);
  });

  it('refuses to edit a closed policy', async () => {
    const { id } = await api.create(base());
    await api.changeStatus(id, { status: 'cancelled', reason: 'Client request' });
    const e = await fails(api.update(id, base()));
    expect(e.status).toBe(409);
    expect(e.rule).toBe('BR-POL-03');
  });
});

describe('status changes (BR-POL-03, BR-SAFE-01)', () => {
  it('only allows the documented transitions', async () => {
    const { id } = await api.create(base());
    const e = await fails(api.changeStatus(id, { status: 'declined' }));
    expect(e.rule).toBe('BR-POL-03');
    expect((await api.get(id)).allowedStatuses).toEqual(['lapsed', 'surrendered', 'matured', 'cancelled']);
  });

  it('needs a reason for lapsed, surrendered and cancelled', async () => {
    const { id } = await api.create(base());
    const e = await fails(api.changeStatus(id, { status: 'surrendered' }));
    expect(e.errors.reason).toBeTruthy();
  });

  it('never lapses without explicit confirmation, then records the reason in history', async () => {
    const { id } = await api.create(base());
    const blocked = await fails(api.changeStatus(id, { status: 'lapsed', reason: 'Unpaid for 3 months' }));
    expect(blocked.rule).toBe('BR-SAFE-01');
    expect((await api.get(id)).status).toBe('in_force');

    await api.changeStatus(id, { status: 'lapsed', reason: 'Unpaid for 3 months', confirmed: true });
    const d = await api.get(id);
    expect(d.status).toBe('lapsed');
    expect(d.history[0]).toMatchObject({ kind: 'status', reason: 'Unpaid for 3 months' });
  });

  it('can reinstate a lapsed policy, and closed policies have no further moves', async () => {
    const { id } = await api.create(base());
    await api.changeStatus(id, { status: 'lapsed', reason: 'Unpaid for 3 months', confirmed: true });
    await api.changeStatus(id, { status: 'reinstated' });
    expect((await api.get(id)).status).toBe('reinstated');
    await api.changeStatus(id, { status: 'matured' });
    const d = await api.get(id);
    expect(d.allowedStatuses).toEqual([]);
    expect(d.editable).toBe(false);
  });

  it('a lapsed policy leaves client totals (BR-POL-04)', async () => {
    const c = activeOwner();
    const { id } = await api.create(base({ ownerId: c.id }));
    const before = (await mockApi.clients.get(c.id)).annualPremiumCents;
    await api.changeStatus(id, { status: 'lapsed', reason: 'Unpaid for 3 months', confirmed: true });
    expect((await mockApi.clients.get(c.id)).annualPremiumCents).toBe(before - 2_500_00 * 12);
  });
});

describe('documents', () => {
  it('applies the upload rules and stores metadata only', async () => {
    const { id } = await api.create(base());
    const bad = await fails(api.addDocument(id, { name: 'contract.exe.pdf', category: 'contract', sizeBytes: 1000, mimeType: 'application/pdf' }));
    expect(bad.errors.file).toBeTruthy();
    const doc = await api.addDocument(id, { name: 'contract.pdf', category: 'contract', sizeBytes: 1000, mimeType: 'application/pdf' });
    expect(Object.keys(doc)).not.toContain('content');
    await api.removeDocument(id, doc.id);
    expect((await api.get(id)).documents).toHaveLength(0);
  });
});

describe('owners', () => {
  it('lists only non-prospect, non-archived clients', async () => {
    const owners = await api.owners();
    const prospects = getState().clients.filter((c) => c.status === 'prospect').map((c) => c.id);
    expect(owners.some((o) => prospects.includes(o.id))).toBe(false);
    expect(owners.length).toBeGreaterThan(50);
  });
});
