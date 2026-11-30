import { beforeEach, describe, expect, it } from 'vitest';
import { setClock } from '@/lib/manila';
import { isApiError } from '@/services/http/errors';
import type { ClientInput } from '@/types/clients';
import { mockApi as api } from './index';
import { getState, resetStore } from './store';

beforeEach(() => {
  setClock(() => new Date('2026-11-26T02:00:00Z'));
  resetStore();
});

const fail = async (p: Promise<unknown>) => {
  const e = await p.then(() => null, (err) => err);
  if (!isApiError(e)) throw new Error('expected an ApiError');
  return e;
};

const input: ClientInput = { firstName: 'Juana', lastName: 'Dela Cruz', phone: '0917 555 0101', email: 'juana@example.test', birthDate: '1990-05-05', status: 'active', tags: [] };

describe('list: search, filter, sort, paginate', () => {
  it('paginates with consistent meta', async () => {
    const p1 = await api.clients.list({ perPage: 25, page: 1 });
    const total = getState().clients.filter((c) => !c.archivedAt).length;
    expect(p1.meta).toMatchObject({ page: 1, perPage: 25, total, lastPage: Math.ceil(total / 25) });
    expect(p1.data).toHaveLength(25);
    const last = await api.clients.list({ perPage: 25, page: p1.meta.lastPage });
    expect(last.data.length).toBe(total - 25 * (p1.meta.lastPage - 1));
    // Out-of-range pages clamp rather than erroring or returning nothing.
    expect((await api.clients.list({ perPage: 25, page: 999 })).meta.page).toBe(p1.meta.lastPage);
  });

  it('returns each client exactly once across pages', async () => {
    const all = await api.clients.listAll();
    const seen = new Set<string>();
    for (let page = 1; ; page++) {
      const r = await api.clients.list({ perPage: 50, page });
      r.data.forEach((c) => seen.add(c.id));
      if (page >= r.meta.lastPage) break;
    }
    expect(seen.size).toBe(all.length);
  });

  it('searches by name, mobile, email and policy number (case-insensitive)', async () => {
    const s = getState();
    const c = s.clients.find((x) => s.policies.some((p) => p.ownerId === x.id))!;
    const policy = s.policies.find((p) => p.ownerId === c.id)!;
    for (const q of [c.firstName.toUpperCase(), `${c.firstName} ${c.lastName}`, c.email, c.phone.slice(0, 8), policy.policyNumber.toLowerCase()]) {
      const rows = (await api.clients.listAll({ q })).map((r) => r.id);
      expect(rows, `query "${q}"`).toContain(c.id);
    }
    expect(await api.clients.listAll({ q: 'zzzz-no-such-person' })).toHaveLength(0);
  });

  it('filters by status, policy ownership, birth month and tag', async () => {
    const prospects = await api.clients.listAll({ status: 'prospect' });
    expect(prospects.length).toBeGreaterThan(0);
    expect(prospects.every((r) => r.status === 'prospect')).toBe(true);

    const withPolicy = await api.clients.listAll({ hasPolicy: 'yes' });
    const without = await api.clients.listAll({ hasPolicy: 'no' });
    expect(withPolicy.every((r) => r.activePolicyCount > 0)).toBe(true);
    expect(without.every((r) => r.activePolicyCount === 0)).toBe(true);
    expect(withPolicy.length + without.length).toBe((await api.clients.listAll()).length);

    const month = Number(getState().clients[0].birthDate.slice(5, 7));
    const born = await api.clients.listAll({ birthMonth: month });
    expect(born.length).toBeGreaterThan(0);

    const tagged = await api.clients.listAll({ tag: 'VIP' });
    expect(tagged.length).toBeGreaterThan(0);
    expect(tagged.every((r) => r.tags.includes('VIP'))).toBe(true);
  });

  it('sorts by name and by premium in both directions', async () => {
    const asc = (await api.clients.listAll({ sort: 'name', dir: 'asc' })).map((r) => r.fullName);
    expect(asc).toEqual([...asc].sort((a, b) => a.localeCompare(b)));
    const desc = (await api.clients.listAll({ sort: 'premium', dir: 'desc' })).map((r) => r.annualPremiumCents);
    expect(desc).toEqual([...desc].sort((a, b) => b - a));
  });

  it('hides archived clients by default and shows them in the archive view', async () => {
    const c = (await api.clients.listAll({ hasPolicy: 'no' }))[0];
    await api.clients.archive(c.id);
    expect((await api.clients.listAll()).some((r) => r.id === c.id)).toBe(false);
    expect((await api.clients.listAll({ showArchived: true })).map((r) => r.id)).toEqual([c.id]);
  });
});

describe('create / update', () => {
  it('creates a client with normalized contact data', async () => {
    const { id } = await api.clients.create(input);
    const c = await api.clients.get(id);
    expect(c.phone).toBe('09175550101');
    expect(c.fullName).toBe('Juana Dela Cruz');
    expect(c.age).toBeGreaterThan(30);
  });

  it('re-validates server-side with field errors', async () => {
    const e = await fail(api.clients.create({ ...input, firstName: '', phone: '12345', email: 'bad', birthDate: '2999-01-01' }));
    expect(e.status).toBe(422);
    expect(Object.keys(e.errors).sort()).toEqual(['birthDate', 'email', 'firstName', 'phone']);
  });

  it('never silently creates a likely duplicate (BR-CLI-03) — but allows it when confirmed', async () => {
    await api.clients.create(input);
    const byPhone = await fail(api.clients.create({ ...input, email: 'other@example.test', firstName: 'Someone' }));
    expect(byPhone.code).toBe('duplicate');
    expect((byPhone.data as { fullName: string }[])[0].fullName).toBe('Juana Dela Cruz');
    const byEmail = await fail(api.clients.create({ ...input, phone: '0917 555 0999', firstName: 'Else' }));
    expect(byEmail.code).toBe('duplicate');
    const byNameDob = await fail(api.clients.create({ ...input, phone: '0917 555 0998', email: 'x@example.test' }));
    expect(byNameDob.code).toBe('duplicate');

    const before = (await api.clients.listAll()).length;
    await api.clients.create({ ...input, email: 'other@example.test', firstName: 'Someone' }, { allowDuplicate: true });
    expect((await api.clients.listAll()).length).toBe(before + 1);
  });

  it('updates a client and blocks taking another client\'s mobile number', async () => {
    const a = await api.clients.create(input);
    const b = await api.clients.create({ ...input, firstName: 'Pedro', lastName: 'Penduko', phone: '0917 555 0202', email: 'pedro@example.test', birthDate: '1985-01-01' });
    await api.clients.update(b.id, { ...input, firstName: 'Pedro', lastName: 'Penduko', phone: '0917 555 0202', email: 'pedro@example.test', birthDate: '1985-01-01', occupation: 'Teacher', tags: ['VIP', 'VIP', ' Referral '] });
    const updated = await api.clients.get(b.id);
    expect(updated.occupation).toBe('Teacher');
    expect(updated.tags).toEqual(['VIP', 'Referral']);
    const clash = await fail(api.clients.update(b.id, { ...input, firstName: 'Pedro', lastName: 'Penduko', email: 'pedro@example.test', birthDate: '1985-01-01', phone: '0917 555 0101' }));
    expect(clash.errors.phone[0]).toMatch(/Juana/);
    expect(a.id).not.toBe(b.id);
  });

  it('returns 404 for unknown clients', async () => {
    expect((await fail(api.clients.get('nope'))).status).toBe(404);
  });
});

describe('prospect → client conversion (BR-CLI-02)', () => {
  it('converts, sets clientSince, and raises the Total Clients KPI', async () => {
    const { id } = await api.clients.create({ ...input, status: 'prospect' });
    const before = (await api.dashboard.summary()).totalClients.value;
    await api.clients.convert(id);
    const c = await api.clients.get(id);
    expect(c.status).toBe('active');
    expect(c.clientSince).toBe('2026-11-26');
    expect((await api.dashboard.summary()).totalClients.value).toBe(before + 1);
  });

  it('needs a birth date, and only prospects can convert', async () => {
    const { id } = await api.clients.create({ ...input, status: 'prospect', birthDate: '' });
    expect((await fail(api.clients.convert(id))).errors.birthDate[0]).toMatch(/birth date/i);
    const active = await api.clients.create({ ...input, firstName: 'Ana', phone: '0917 555 0303', email: 'ana@example.test', birthDate: '1991-01-01' });
    expect((await fail(api.clients.convert(active.id))).rule).toBe('BR-CLI-02');
  });
});

describe('archive rules (BR-POL-05)', () => {
  it('blocks archiving a client with active policies unless forced', async () => {
    const withPolicy = (await api.clients.listAll({ hasPolicy: 'yes' }))[0];
    const e = await fail(api.clients.archive(withPolicy.id));
    expect(e.status).toBe(409);
    expect(e.rule).toBe('BR-POL-05');
    expect((await api.clients.get(withPolicy.id)).archived).toBe(false);
    await api.clients.archive(withPolicy.id, { force: true });
    expect((await api.clients.get(withPolicy.id)).archived).toBe(true);
  });

  it('archived clients drop out of dashboard figures and can be restored', async () => {
    const c = await api.clients.create(input); // a fresh active client has no policies, so archiving needs no override
    const before = (await api.dashboard.summary()).totalClients.value;
    await api.clients.archive(c.id);
    expect((await api.dashboard.summary()).totalClients.value).toBe(before - 1);
    await api.clients.restore(c.id);
    expect((await api.dashboard.summary()).totalClients.value).toBe(before);
  });

  it('deletes permanently only archived clients without policies (BR-CLI-05)', async () => {
    const c = await api.clients.create(input);
    expect((await fail(api.clients.remove(c.id))).rule).toBe('BR-CLI-05');
    await api.clients.archive(c.id);
    await api.clients.remove(c.id);
    expect((await fail(api.clients.get(c.id))).status).toBe(404);

    const withPolicy = getState().clients.find((x) => getState().policies.some((p) => p.ownerId === x.id))!;
    await api.clients.archive(withPolicy.id, { force: true });
    const e = await fail(api.clients.remove(withPolicy.id));
    expect(e.status).toBe(409);
    expect(getState().clients.some((x) => x.id === withPolicy.id)).toBe(true);
  });
});

describe('notes, dependents, documents', () => {
  it('adds and removes notes with validation and an activity trail', async () => {
    const { id } = await api.clients.create(input);
    expect((await fail(api.clients.addNote(id, '   '))).errors.body).toBeTruthy();
    expect((await fail(api.clients.addNote(id, 'x'.repeat(2001)))).errors.body[0]).toMatch(/2,000/);
    const note = await api.clients.addNote(id, 'Prefers evening calls');
    let c = await api.clients.get(id);
    expect(c.notes[0].body).toBe('Prefers evening calls');
    expect(c.timeline.some((a) => a.message.includes('Note added'))).toBe(true);
    await api.clients.removeNote(id, note.id);
    c = await api.clients.get(id);
    expect(c.notes).toHaveLength(0);
  });

  it('keeps beneficiary shares within 100%', async () => {
    const { id } = await api.clients.create(input);
    await api.clients.addDependent(id, { name: 'Jose Dela Cruz', relationship: 'spouse', isBeneficiary: true, percent: 70 });
    const over = await fail(api.clients.addDependent(id, { name: 'Baby Dela Cruz', relationship: 'child', isBeneficiary: true, percent: 40 }));
    expect(over.errors.percent[0]).toMatch(/Only 30% is left/);
    await api.clients.addDependent(id, { name: 'Baby Dela Cruz', relationship: 'child', isBeneficiary: true, percent: 30 });
    const dependentOnly = await api.clients.addDependent(id, { name: 'Lola Dela Cruz', relationship: 'parent', isBeneficiary: false, percent: 55 });
    expect(dependentOnly.percent).toBe(0); // non-beneficiaries never carry a share
    const c = await api.clients.get(id);
    expect(c.dependents.filter((d) => d.isBeneficiary).reduce((s, d) => s + d.percent, 0)).toBe(100);
  });

  it('applies the upload rules server-side and stores metadata only', async () => {
    const { id } = await api.clients.create(input);
    const bad = await fail(api.clients.addDocument(id, { name: 'virus.exe', category: 'other', sizeBytes: 1000, mimeType: 'application/octet-stream' }));
    expect(bad.errors.file[0]).toMatch(/aren't allowed/);
    const big = await fail(api.clients.addDocument(id, { name: 'scan.pdf', category: 'id', sizeBytes: 6 * 1024 * 1024, mimeType: 'application/pdf' }));
    expect(big.errors.file[0]).toMatch(/too large/);
    const doc = await api.clients.addDocument(id, { name: 'valid-id.pdf', category: 'id', sizeBytes: 100_000, mimeType: 'application/pdf' });
    expect(Object.keys(doc).sort()).toEqual(['category', 'id', 'mimeType', 'name', 'sizeBytes', 'uploadedAt']); // no file bytes in the mock
    await api.clients.removeDocument(id, doc.id);
    expect((await api.clients.get(id)).documents).toHaveLength(0);
  });
});

describe('detail & bulk', () => {
  it('derives policies, premium and overdue amounts from the data', async () => {
    const s = getState();
    const owner = s.clients.find((c) => s.policies.filter((p) => p.ownerId === c.id).length >= 2)!;
    const d = await api.clients.get(owner.id);
    expect(d.policies).toHaveLength(s.policies.filter((p) => p.ownerId === owner.id).length);
    expect(d.annualPremiumCents).toBeGreaterThan(0);
    expect(d.overdueCents).toBeGreaterThanOrEqual(0);
    expect(d.nextBirthday >= '2026-11-26').toBe(true);
  });

  it('bulk-adds a tag once per client and validates it', async () => {
    const ids = (await api.clients.list({ perPage: 3 })).data.map((r) => r.id);
    expect((await api.clients.bulkAddTag(ids, 'Q4 review')).updated).toBe(3);
    expect((await api.clients.bulkAddTag(ids, 'Q4 review')).updated).toBe(0); // idempotent
    expect(await api.clients.tags()).toContain('Q4 review');
    expect((await fail(api.clients.bulkAddTag(ids, '  '))).status).toBe(422);
  });
});

describe('client since (existing clients back to 2015)', () => {
  const base = { firstName: 'Lorna', lastName: 'Aguilar', phone: '09189990001', email: 'lorna@example.test', birthDate: '1980-02-02', status: 'active' as const, tags: [] };

  it('records an existing client with their real start year, and filters by year', async () => {
    const { id } = await api.clients.create({ ...base, clientSince: '2016-01-01' });
    expect((await api.clients.get(id)).clientSince).toBe('2016-01-01');
    const rows = await api.clients.listAll({ sinceYear: 2016 });
    expect(rows.some((r) => r.id === id)).toBe(true);
    expect(rows.every((r) => r.clientSince.startsWith('2016') && r.status !== 'prospect')).toBe(true);
  });

  it('defaults to today when no year is given, and rejects before 2015 or in the future', async () => {
    const { id } = await api.clients.create({ ...base, phone: '09189990002', email: 'l2@example.test' });
    expect((await api.clients.get(id)).clientSince).toBe('2026-11-26');
    const old = await api.clients.create({ ...base, phone: '09189990003', email: 'l3@example.test', clientSince: '2014-12-31' }).catch((e) => e);
    expect(old.errors.clientSince[0]).toMatch(/2015/);
    const future = await api.clients.create({ ...base, phone: '09189990004', email: 'l4@example.test', clientSince: '2027-01-01' }).catch((e) => e);
    expect(future.errors.clientSince[0]).toMatch(/future/);
  });

  it('editing can change the start year', async () => {
    const c = getState().clients.find((x) => x.status === 'active')!;
    const detail = await api.clients.get(c.id);
    await api.clients.update(c.id, { firstName: detail.firstName, lastName: detail.lastName, phone: detail.phone, email: detail.email, birthDate: detail.birthDate, status: 'active', tags: detail.tags, clientSince: '2015-01-01' });
    expect((await api.clients.get(c.id)).clientSince).toBe('2015-01-01');
  });

  it('sample clients span 2015 to this year', () => {
    const years = new Set(getState().clients.filter((c) => c.status !== 'prospect').map((c) => Number(c.clientSince.slice(0, 4))));
    expect(Math.min(...years)).toBe(2015);
    expect(Math.max(...years)).toBe(2026);
  });
});

describe('issue year follows the policies', () => {
  it("every client's issue date is the issue date of their earliest policy", () => {
    const s = getState();
    s.clients.filter((c) => c.status !== 'prospect').forEach((c) => {
      const first = s.policies.filter((p) => p.ownerId === c.id).map((p) => p.issueDate).sort()[0];
      if (first) expect(c.clientSince).toBe(first);
    });
  });

  it('registering an older policy moves the issue year back', async () => {
    const c = getState().clients.find((x) => x.status === 'active' && x.clientSince > '2020-01-01')!;
    await api.policies.create({
      ownerId: c.id, policyNumber: 'OLD-2017', productName: 'Whole Life Protect', productType: 'life', status: 'in_force', issueDate: '2017-03-10',
      premiumCents: 2_000_00, mode: 'monthly', paymentMethod: 'auto_debit', insured: { name: 'Self', relationship: 'self' }, beneficiaries: [],
    });
    expect(getState().clients.find((x) => x.id === c.id)!.clientSince).toBe('2017-03-10');
    expect((await api.clients.listAll({ sinceYear: 2017 })).some((r) => r.id === c.id)).toBe(true);
  });
});
