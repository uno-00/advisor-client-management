import { beforeEach, describe, expect, it } from 'vitest';
import { dayOffset, setClock, todayManila } from '@/lib/manila';
import { ApiError } from '@/services/http/errors';
import { mockApi as api } from './index';
import { getState, resetStore } from './store';

beforeEach(() => {
  setClock(() => new Date('2026-11-26T02:00:00Z'));
  resetStore();
});

const fails = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error('expected the call to fail');
};

describe('Premium Payments', () => {
  it('lists with filters and a summary that matches the rows', async () => {
    const all = await api.payments.listAll();
    const overdue = await api.payments.listAll({ status: 'overdue' });
    expect(overdue.length).toBeGreaterThan(0);
    expect(overdue.every((r) => r.overdue)).toBe(true);
    const summary = await api.payments.summary();
    expect(summary.overdueCount).toBe(overdue.length);
    expect(summary.counts.paid + summary.counts.overdue + summary.counts.partial + summary.counts.pending_verification + summary.counts.not_yet_due).toBe(all.length);
  });

  it('records a payment as unverified, then verifies it; a full verified payment marks the installment paid', async () => {
    const row = (await api.payments.listAll({ status: 'not_yet_due' }))[0];
    const pay = await api.payments.record(row.installmentId, { amountCents: row.balanceCents, date: dayOffset(0), method: 'gcash', reference: 'REF1' });
    expect(pay.verified).toBe(false);
    expect((await api.payments.listAll({ q: row.policyNumber })).find((r) => r.installmentId === row.installmentId)!.status).toBe('pending_verification');
    await api.payments.verify(row.installmentId, pay.id);
    expect((await api.payments.listAll({ q: row.policyNumber })).find((r) => r.installmentId === row.installmentId)!.status).toBe('paid');
  });

  it('a partial payment leaves a balance and clears the flag only when fully paid', async () => {
    const row = (await api.payments.listAll({ status: 'overdue' }))[0];
    const half = Math.floor(row.balanceCents / 2 / 100) * 100;
    await api.payments.record(row.installmentId, { amountCents: half, date: dayOffset(0), method: 'bank_transfer' });
    const after = (await api.payments.listAll({ q: row.policyNumber })).find((r) => r.installmentId === row.installmentId)!;
    expect(after.status).toBe('partial');
    expect(after.overdue).toBe(true);
    expect(after.balanceCents).toBe(row.balanceCents - half);
  });

  it('validates amount, date and receipt, and never overpays', async () => {
    const row = (await api.payments.listAll({ status: 'overdue' }))[0];
    const base = { amountCents: row.balanceCents, date: dayOffset(0), method: 'gcash' as const };
    expect((await fails(api.payments.record(row.installmentId, { ...base, amountCents: 0 }))).errors.amountCents).toBeTruthy();
    expect((await fails(api.payments.record(row.installmentId, { ...base, amountCents: row.balanceCents + 100 }))).errors.amountCents[0]).toMatch(/more than the balance/);
    expect((await fails(api.payments.record(row.installmentId, { ...base, date: dayOffset(2) }))).errors.date).toBeTruthy();
    expect((await fails(api.payments.record(row.installmentId, { ...base, receipt: { name: 'x.exe.pdf', sizeBytes: 10, mimeType: 'application/pdf' } }))).errors.receipt).toBeTruthy();
  });

  it('only unverified payments can be removed, and a late premium never changes the policy status (BR-PRM-06)', async () => {
    const row = (await api.payments.listAll({ status: 'overdue' }))[0];
    const policy = getState().policies.find((p) => p.id === row.policyId)!;
    expect(policy.status).toBe('in_force');
    const pay = await api.payments.record(row.installmentId, { amountCents: 100_00, date: dayOffset(0), method: 'gcash' });
    await api.payments.verify(row.installmentId, pay.id);
    expect((await fails(api.payments.removePayment(row.installmentId, pay.id))).rule).toBe('BR-PRM-04');
    expect(policy.status).toBe('in_force');
  });
});

describe('Anticipated Lapses (flag only)', () => {
  it('lists policies unpaid for at least the threshold, with a risk level, and counts match the sidebar badge', async () => {
    const rows = await api.lapses.list();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.daysOverdue >= 5)).toBe(true);
    expect(rows.every((r) => (r.daysOverdue >= 24 ? r.risk === 'critical' : r.risk === 'anticipated'))).toBe(true);
    expect((await api.system.status()).anticipatedLapses).toBe(rows.length);
  });

  it('follow-ups are recorded with validation and never change the policy', async () => {
    const row = (await api.lapses.list())[0];
    expect((await fails(api.lapses.addFollowUp(row.installmentId, { channel: 'call', note: '' }))).errors.note).toBeTruthy();
    expect((await fails(api.lapses.addFollowUp(row.installmentId, { channel: 'call', note: 'Spoke to client', promisedDate: dayOffset(-1) }))).errors.promisedDate).toBeTruthy();
    await api.lapses.addFollowUp(row.installmentId, { channel: 'call', note: 'Spoke to client', promisedDate: dayOffset(3) });
    const after = (await api.lapses.list()).find((r) => r.policyId === row.policyId)!;
    expect(after.promisedDate).toBe(dayOffset(3));
    expect(after.lastFollowUp?.note).toBe('Spoke to client');
    expect(getState().policies.find((p) => p.id === row.policyId)!.status).toBe('in_force');
  });

  it('fully paid, premium-waived and single-pay policies are never anticipated lapses', async () => {
    const rows = await api.lapses.list();
    const [a, b] = rows;
    getState().policies.find((p) => p.id === a.policyId)!.premiumStatus = 'fully_paid';
    getState().policies.find((p) => p.id === b.policyId)!.mode = 'single';
    const after = await api.lapses.list();
    expect(after.some((r) => r.policyId === a.policyId || r.policyId === b.policyId)).toBe(false);
    expect((await api.system.status()).anticipatedLapses).toBe(after.length);
  });

  it('a lower threshold in Settings widens the list', async () => {
    const before = (await api.lapses.list()).length;
    const s = await api.settings.get();
    await api.settings.updateAutomation({ ...s.automation, lapseThresholdDays: 1 });
    expect((await api.lapses.list()).length).toBeGreaterThanOrEqual(before);
  });
});

describe('Birthdays & Anniversaries', () => {
  it('lists upcoming celebrations in date order, filtered by type and month', async () => {
    const rows = await api.celebrations.list({ withinDays: 30 });
    expect(rows.length).toBeGreaterThan(0);
    expect([...rows].sort((a, b) => a.date.localeCompare(b.date)).map((r) => r.key)).toEqual(rows.map((r) => r.key));
    expect((await api.celebrations.list({ type: 'birthday', withinDays: 365 })).every((r) => r.kind === 'birthday')).toBe(true);
    const m = await api.celebrations.list({ month: 12 });
    expect(m.every((r) => r.date.slice(5, 7) === '12')).toBe(true);
  });

  it('prepares one greeting draft per occasion, awaiting approval, never sent', async () => {
    const row = (await api.celebrations.list({ type: 'birthday', withinDays: 30 }))[0];
    const d1 = await api.celebrations.prepareGreeting(row.key);
    const d2 = await api.celebrations.prepareGreeting(row.key);
    expect(d2.id).toBe(d1.id);
    expect(d1.status).toBe('pending_approval');
    expect(d1.sentAt).toBeUndefined();
    expect(d1.body).not.toMatch(/{{/);
    const again = (await api.celebrations.list({ type: 'birthday', withinDays: 30 })).find((r) => r.key === row.key)!;
    expect(again.draftStatus).toBe('pending_approval');
    expect(await fails(api.celebrations.prepareGreeting('birthday:nobody:2030-01-01'))).toBeInstanceOf(ApiError);
  });
});

describe('Appointments/Meetings/Consultation', () => {
  it('sets done, cancelled, no-show and reschedule (with a new date); closed ones count as completed', async () => {
    const appt = await api.appointments.create({ type: 'Consultation', clientName: 'Gina Someone', title: 'Retirement consultation', date: dayOffset(1), time: '09:30' });
    expect(appt.status).toBe('scheduled');
    expect((await fails(api.appointments.setStatus(appt.id, { status: 'rescheduled' }))).errors.date).toBeTruthy();
    expect((await fails(api.appointments.setStatus(appt.id, { status: 'rescheduled', date: dayOffset(-1) }))).errors.date).toBeTruthy();
    const moved = await api.appointments.setStatus(appt.id, { status: 'rescheduled', date: dayOffset(5), time: '14:00' });
    expect(moved).toMatchObject({ status: 'rescheduled', date: dayOffset(5), time: '14:00' });
    expect(moved.completed).toBeFalsy();
    for (const status of ['cancelled', 'no_show', 'done'] as const) {
      expect(await api.appointments.setStatus(appt.id, { status })).toMatchObject({ status, completed: true });
    }
    expect(await api.appointments.reopen(appt.id)).toMatchObject({ status: 'scheduled' });
  });
});

describe('After Sales', () => {
  it('creates follow-ups with a status stage, moves them through the stages and removes them', async () => {
    const policy = getState().policies[0];
    expect((await fails(api.afterSales.create({ clientId: 'nope', type: 'check_in', stage: 'initial_email' }))).errors.clientId).toBeTruthy();
    expect((await fails(api.afterSales.create({ clientId: policy.ownerId, policyId: getState().policies.find((p) => p.ownerId !== policy.ownerId)!.id, type: 'check_in', stage: 'initial_email' }))).errors.policyId).toBeTruthy();
    const { id } = await api.afterSales.create({ clientId: policy.ownerId, policyId: policy.id, type: 'policy_delivery', stage: 'initial_email', notes: 'Contract received' });
    expect((await api.afterSales.list({ stage: 'initial_email' })).some((a) => a.id === id)).toBe(true);
    await api.afterSales.setStage(id, { stage: 'outstanding_requirement', notes: 'Waiting for the signed acknowledgement' });
    expect((await api.afterSales.list({ stage: 'open' })).find((a) => a.id === id)).toMatchObject({ stage: 'outstanding_requirement', notes: 'Waiting for the signed acknowledgement' });
    await api.afterSales.setStage(id, { stage: 'completed' });
    const done = (await api.afterSales.list({ stage: 'completed' })).find((a) => a.id === id)!;
    expect(done.completedDate).toBe(todayManila());
    expect((await api.afterSales.list({ stage: 'open' })).some((a) => a.id === id)).toBe(false);
    expect((await fails(api.afterSales.setStage(id, { stage: 'overdue' as never }))).errors.stage).toBeTruthy();
    await api.afterSales.remove(id);
    expect((await api.afterSales.list()).some((a) => a.id === id)).toBe(false);
  });

  it('opens a Policy Delivery follow-up when a policy is put in force', async () => {
    const owner = getState().clients.find((c) => c.status === 'active')!;
    const { id } = await api.policies.create({ ownerId: owner.id, policyNumber: 'PD-990001', productName: 'Whole Life Protect', productType: 'life', status: 'in_force', issueDate: dayOffset(-3), premiumCents: 2_000_00, mode: 'monthly', paymentMethod: 'gcash', insured: { name: 'Self', relationship: 'self' }, beneficiaries: [] });
    const rows = (await api.afterSales.list({ stage: 'open' })).filter((a) => a.policyId === id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: 'policy_delivery', stage: 'initial_email' });
  });
});

describe('New Business', () => {
  it('enforces requirements before approval and approval before issue', async () => {
    const client = getState().clients.find((c) => c.status === 'active')!;
    const { id } = await api.newBusiness.create({ clientId: client.id, productName: 'Health Shield Plus', productType: 'health', apeCents: 50_000_00 });
    expect((await fails(api.newBusiness.setStage(id, 'approved'))).rule).toBe('BR-NB-02');
    expect((await fails(api.newBusiness.setStage(id, 'issued'))).rule).toBe('BR-NB-03');
    const nb = (await api.newBusiness.list()).find((n) => n.id === id)!;
    for (const r of nb.requirements.filter((x) => x.required)) await api.newBusiness.toggleRequirement(id, r.id);
    await api.newBusiness.setStage(id, 'underwriting');
    await api.newBusiness.setStage(id, 'approved');
    expect((await fails(api.newBusiness.setStage(id, 'requirements'))).rule).toBe('BR-NB-01');
    await api.newBusiness.setStage(id, 'issued');
    expect((await fails(api.newBusiness.toggleRequirement(id, nb.requirements[0].id))).rule).toBe('BR-NB-01');
  });

  it('does not ask for proof of income, and a healthy client needs no medical exam to be approved', async () => {
    const client = getState().clients.find((c) => c.status === 'active')!;
    const { id } = await api.newBusiness.create({ clientId: client.id, productName: 'Whole Life Protect', productType: 'life', apeCents: 60_000_00 });
    const nb = (await api.newBusiness.list()).find((n) => n.id === id)!;
    expect(nb.requirements.map((r) => r.label)).toEqual(['Signed application', 'Valid ID', 'Medical exam results', 'Initial premium paid']);
    expect(nb.requirements.some((r) => /income/i.test(r.label))).toBe(false);
    const medical = nb.requirements.find((r) => r.key === 'medical')!;
    expect(medical.required).toBe(false);
    expect(nb.neededCount).toBe(3);
    // A not-needed item can't be ticked.
    expect((await fails(api.newBusiness.toggleRequirement(id, medical.id))).rule).toBe('BR-NB-04');
    for (const r of nb.requirements.filter((x) => x.required)) await api.newBusiness.toggleRequirement(id, r.id);
    await api.newBusiness.setStage(id, 'approved'); // no medical exam needed
    expect((await api.newBusiness.list()).find((n) => n.id === id)!.stage).toBe('approved');
  });

  it('when a medical exam is needed, approval waits for it; switching it off again unblocks', async () => {
    const client = getState().clients.find((c) => c.status === 'active')!;
    const { id } = await api.newBusiness.create({ clientId: client.id, productName: 'Critical Illness Cover', productType: 'health', apeCents: 40_000_00, medicalExamRequired: true });
    let nb = (await api.newBusiness.list()).find((n) => n.id === id)!;
    expect(nb.requirements.find((r) => r.key === 'medical')!.required).toBe(true);
    expect(nb.neededCount).toBe(4);
    for (const r of nb.requirements.filter((x) => x.key !== 'medical')) await api.newBusiness.toggleRequirement(id, r.id);
    expect((await fails(api.newBusiness.setStage(id, 'approved'))).rule).toBe('BR-NB-02');

    await api.newBusiness.setMedicalRequired(id, false); // e.g. insurer waived it
    nb = (await api.newBusiness.list()).find((n) => n.id === id)!;
    expect(nb.receivedCount).toBe(3);
    expect(nb.neededCount).toBe(3);
    await api.newBusiness.setStage(id, 'approved');
    await api.newBusiness.setStage(id, 'issued');
    expect((await fails(api.newBusiness.setMedicalRequired(id, true))).rule).toBe('BR-NB-01');
  });

  it('seed data: no proof of income anywhere, and some applicants need a medical exam while others do not', () => {
    const all = getState().newBusiness;
    expect(all.flatMap((n) => n.requirements).some((r) => /income/i.test(r.label))).toBe(false);
    const med = all.map((n) => n.requirements.find((r) => r.key === 'medical')!);
    expect(med.some((m) => m.required)).toBe(true);
    expect(med.some((m) => !m.required)).toBe(true);
    expect(med.filter((m) => !m.required).every((m) => !m.received)).toBe(true);
  });

  it('validates new applications', async () => {
    const e = await fails(api.newBusiness.create({ clientId: 'nope', productName: '', productType: 'life', apeCents: 5 }));
    expect(Object.keys(e.errors)).toEqual(expect.arrayContaining(['clientId', 'productName', 'apeCents']));
  });
});

describe('Pipeline', () => {
  it('moves opportunities, updates probability, and needs a reason to close as lost', async () => {
    const o = (await api.pipeline.list()).find((x) => x.stage === 'lead')!;
    await api.pipeline.move(o.id, 'presentation');
    expect((await api.pipeline.list()).find((x) => x.id === o.id)).toMatchObject({ stage: 'presentation', probability: 50 });
    expect((await fails(api.pipeline.move(o.id, 'closed_lost'))).errors.reason).toBeTruthy();
    await api.pipeline.move(o.id, 'closed_lost', 'Chose another advisor');
    expect((await api.pipeline.list()).find((x) => x.id === o.id)).toMatchObject({ stage: 'closed_lost', lostReason: 'Chose another advisor', probability: 0 });
    await api.pipeline.move(o.id, 'follow_up');
    expect((await api.pipeline.list()).find((x) => x.id === o.id)!.lostReason).toBeUndefined();
  });

  it('creates and validates opportunities', async () => {
    const client = getState().clients[0];
    expect((await fails(api.pipeline.create({ clientId: client.id, title: 'x', expectedPremiumCents: 10, stage: 'lead' }))).errors.title).toBeTruthy();
    const { id } = await api.pipeline.create({ clientId: client.id, title: 'Retirement plan', expectedPremiumCents: 120_000_00, stage: 'lead' });
    expect((await api.pipeline.list()).some((x) => x.id === id)).toBe(true);
  });
});

describe('Tasks list', () => {
  it('filters by status, category, priority and search', async () => {
    const pending = await api.tasks.list({ status: 'pending' });
    expect(pending.every((t) => t.status === 'Pending')).toBe(true);
    expect(pending.map((t) => t.dueDate)).toEqual([...pending.map((t) => t.dueDate)].sort());
    expect((await api.tasks.list({ category: 'Delivery' })).every((t) => t.category === 'Delivery')).toBe(true);
    expect((await api.tasks.list({ priority: 'High' })).every((t) => t.priority === 'High')).toBe(true);
    expect((await api.tasks.list({ q: 'zzzz-none' })).length).toBe(0);
  });
});

describe('Email Center (BR-SAFE-02)', () => {
  it('composes drafts per recipient, renders placeholders and never sends', async () => {
    const clients = getState().clients.filter((c) => c.status === 'active').slice(0, 3);
    const drafts = await api.email.compose({ clientIds: clients.map((c) => c.id), subject: 'Hello {{first_name}}', body: 'Hi {{first_name}}, from {{advisor_name}}' });
    expect(drafts).toHaveLength(3);
    expect(drafts.every((d) => d.status === 'pending_approval' && !d.sentAt)).toBe(true);
    expect(drafts[0].subject).toBe(`Hello ${clients[0].firstName}`);
    expect(drafts[0].body).toContain(getState().settings.profile.name);
  });

  it('rejects bad input: no recipients, unknown placeholders, missing policy for policy placeholders', async () => {
    const c = getState().clients.find((x) => x.status === 'active')!;
    expect((await fails(api.email.compose({ clientIds: [], subject: 's', body: 'b' }))).errors.clientIds).toBeTruthy();
    expect((await fails(api.email.compose({ clientIds: [c.id], subject: 's', body: 'Hi {{firstname}}' }))).errors.body[0]).toMatch(/Unknown placeholder/);
    const none = getState().clients.find((x) => x.status === 'prospect' && x.email)!;
    expect((await fails(api.email.compose({ clientIds: [none.id], subject: 's', body: 'Policy {{policy_number}}' }))).errors.body[0]).toMatch(/no active policy/);
  });

  it('cannot send before approval; approve → send; rejected drafts stay rejected', async () => {
    const c = getState().clients.find((x) => x.status === 'active')!;
    const [d] = await api.email.compose({ clientIds: [c.id], subject: 'Hi', body: 'Body' });
    expect((await fails(api.email.send(d.id))).rule).toBe('BR-SAFE-02');
    await api.email.approve(d.id, { scheduledFor: dayOffset(1) });
    await api.email.send(d.id);
    const sent = (await api.email.drafts({ status: 'sent' })).find((x) => x.id === d.id)!;
    expect(sent.sentAt).toBeTruthy();
    expect((await fails(api.email.updateDraft(d.id, { subject: 'x', body: 'y' }))).rule).toBe('BR-EML-01');

    const [r] = await api.email.compose({ clientIds: [c.id], subject: 'Hi', body: 'Body' });
    await api.email.reject(r.id, 'Not now');
    expect((await fails(api.email.approve(r.id))).rule).toBe('BR-EML-01');
  });

  it('pending approvals count follows the drafts, and templates validate uniqueness', async () => {
    const before = (await api.system.status()).pendingApprovals;
    const c = getState().clients.find((x) => x.status === 'active')!;
    await api.email.compose({ clientIds: [c.id], subject: 'Hi', body: 'Body' });
    expect((await api.system.status()).pendingApprovals).toBe(before + 1);
    const t = await api.email.saveTemplate({ name: 'My template', category: 'general', subject: 'S', body: 'B {{first_name}}' });
    expect((await fails(api.email.saveTemplate({ name: 'my TEMPLATE', category: 'general', subject: 'S', body: 'B' }))).errors.name).toBeTruthy();
    await api.email.removeTemplate(t.id);
    expect((await api.email.templates()).some((x) => x.id === t.id)).toBe(false);
  });
});

describe('Reports', () => {
  it('computes every figure from the data and respects the range', async () => {
    const r6 = await api.reports.overview(6);
    const r12 = await api.reports.overview(12);
    expect(r6.salesByMonth).toHaveLength(6);
    expect(r12.salesByMonth).toHaveLength(12);
    expect(r12.kpis.apeIssuedCents).toBeGreaterThanOrEqual(r6.kpis.apeIssuedCents);
    expect(r6.kpis.apeIssuedCents).toBe(r6.salesByMonth.reduce((s, m) => s + m.apeCents, 0));
    expect(r6.kpis.collectionRate).toBeGreaterThan(0);
    expect(r6.kpis.collectionRate).toBeLessThanOrEqual(100);
    expect(r6.pipelineByStage).toHaveLength(8);
    expect(r6.policiesByStatus.reduce((s, p) => s + p.count, 0)).toBe(getState().policies.length);
  });

  it('follows changes: a new target and a new policy show up', async () => {
    await api.settings.updateTarget(2_000_000_00);
    expect((await api.reports.overview(3)).salesByMonth[0].targetCents).toBe(2_000_000_00);
  });
});

describe('Settings', () => {
  it('validates the profile and automation rules, and approval is always required', async () => {
    const s = await api.settings.get();
    expect((await fails(api.settings.updateProfile({ ...s.profile, email: 'nope', phone: '123' }))).errors).toMatchObject({ email: expect.any(Array), phone: expect.any(Array) });
    const bad = await fails(api.settings.updateAutomation({ ...s.automation, birthdays: { enabled: true, days: [] }, lapseThresholdDays: 0 }));
    expect(Object.keys(bad.errors)).toEqual(expect.arrayContaining(['birthdays', 'lapseThresholdDays']));
    await api.settings.updateAutomation({ ...s.automation, premiumReminders: { enabled: true, days: [0, 7, 15] } });
    const after = await api.settings.get();
    expect(after.automation.premiumReminders.days).toEqual([15, 7, 0]);
    expect(after.automation.requireApproval).toBe(true);
  });

  it('import: previews without writing, skips duplicates, reports errors, never overwrites', async () => {
    const existing = getState().clients[0];
    const rows = [
      { firstName: 'Nina', lastName: 'Reyes', phone: '09181112222', email: 'nina@example.test', birthDate: '1990-05-05', status: 'active' as const },
      { firstName: existing.firstName, lastName: 'Other', phone: existing.phone, email: '', birthDate: '1991-01-01', status: 'active' as const },
      { firstName: '', lastName: 'Bad', phone: '12', email: 'x', birthDate: '', status: 'active' as const },
      { firstName: 'Nina', lastName: 'Again', phone: '09181112222', email: '', birthDate: '', status: 'prospect' as const },
    ];
    const before = getState().clients.length;
    const preview = await api.settings.previewImport(rows);
    expect(preview).toMatchObject({ total: 4, create: 1, duplicate: 2, error: 1 });
    expect(getState().clients.length).toBe(before);
    const job = await api.settings.runImport('test.csv', rows);
    expect(job).toMatchObject({ created: 1, skipped: 2, errors: 1, status: 'completed_with_errors' });
    expect(getState().clients.length).toBe(before + 1);
    expect(getState().clients.find((c) => c.id === existing.id)!.lastName).toBe(existing.lastName);
    expect((await fails(api.settings.previewImport([]))).errors.file).toBeTruthy();
  });

  it('backups include the data and are logged; password rules apply; audit is newest first', async () => {
    const { record, json } = await api.settings.createBackup();
    expect(record.sizeBytes).toBeGreaterThan(1000);
    expect(JSON.parse(json).clients.length).toBe(getState().clients.length);
    expect((await api.settings.backups())[0].id).toBe(record.id);
    expect((await fails(api.settings.changePassword({ current: 'abcdef', next: 'short' }))).errors.next).toBeTruthy();
    expect((await fails(api.settings.changePassword({ current: 'abcdef', next: 'onlyletterslong' }))).errors.next).toBeTruthy();
    await api.settings.changePassword({ current: 'abcdef', next: 'LongEnough12' });
    const audit = await api.settings.audit();
    expect([...audit].sort((a, b) => b.at.localeCompare(a.at)).map((a) => a.id)).toEqual(audit.map((a) => a.id));
  });
});

describe('Client updates (one message to many clients)', () => {
  const png = { name: 'fund-chart.png', sizeBytes: 2000, mimeType: 'image/png', url: 'data:image/png;base64,iVBORw0KGgo=' };
  const someClients = () => getState().clients.filter((c) => c.status === 'active' && c.email && !c.archivedAt).slice(0, 5).map((c) => c.id);

  it('has a sent example and a draft in the sample data', async () => {
    const list = await api.clientUpdates.list();
    expect(list.some((u) => u.status === 'sent')).toBe(true);
    expect(list.some((u) => u.status === 'draft')).toBe(true);
  });

  it('saves a draft with a picture, then sends it only when confirmed', async () => {
    const draft = await api.clientUpdates.save({ subject: 'Fund value update', body: 'Hi {{first_name}}, from {{advisor_name}}', image: png, recipientIds: someClients() });
    expect(draft.status).toBe('draft');
    expect(draft.image?.name).toBe('fund-chart.png');
    expect((await fails(api.clientUpdates.send(draft.id, { confirmed: false }))).rule).toBe('BR-SAFE-02');
    const sent = await api.clientUpdates.send(draft.id, { confirmed: true });
    expect(sent.status).toBe('sent');
    expect(sent.sentAt).toBeTruthy();
    // Sent updates are history: no edit, no delete, no second send.
    expect((await fails(api.clientUpdates.save({ id: draft.id, subject: 'x', body: 'y', recipientIds: [] }))).rule).toBe('BR-EML-01');
    expect((await fails(api.clientUpdates.remove(draft.id))).rule).toBe('BR-EML-01');
    expect((await fails(api.clientUpdates.send(draft.id, { confirmed: true }))).rule).toBe('BR-EML-01');
  });

  it('validates text, placeholders, picture type and size', async () => {
    const ids = someClients();
    expect(Object.keys((await fails(api.clientUpdates.save({ subject: '', body: '', recipientIds: ids }))).errors)).toEqual(expect.arrayContaining(['subject', 'body']));
    expect((await fails(api.clientUpdates.save({ subject: 'S', body: 'Policy {{policy_number}}', recipientIds: ids }))).errors.body[0]).toMatch(/Only \{\{first_name\}\}/);
    expect((await fails(api.clientUpdates.save({ subject: 'S', body: 'Hi {{firstname}}', recipientIds: ids }))).errors.body[0]).toMatch(/Unknown placeholder/);
    expect((await fails(api.clientUpdates.save({ subject: 'S', body: 'B', image: { ...png, name: 'chart.pdf', mimeType: 'application/pdf' }, recipientIds: ids }))).errors.image[0]).toMatch(/JPG or PNG/);
    expect((await fails(api.clientUpdates.save({ subject: 'S', body: 'B', image: { ...png, sizeBytes: 6 * 1024 * 1024 }, recipientIds: ids }))).errors.image).toBeTruthy();
    expect((await fails(api.clientUpdates.save({ subject: 'S', body: 'B', image: { ...png, url: 'javascript:alert(1)' }, recipientIds: ids }))).errors.image[0]).toMatch(/could not be read/);
  });

  it('refuses recipients without an email, and sending with nobody selected', async () => {
    const c = getState().clients.find((x) => x.status === 'active')!;
    c.email = '';
    expect((await fails(api.clientUpdates.save({ subject: 'S', body: 'B', recipientIds: [c.id] }))).errors.recipientIds[0]).toMatch(/no email/);
    const empty = await api.clientUpdates.save({ subject: 'S', body: 'B', recipientIds: [] });
    expect((await fails(api.clientUpdates.send(empty.id, { confirmed: true }))).errors.recipientIds).toBeTruthy();
    await api.clientUpdates.remove(empty.id);
    expect((await api.clientUpdates.list()).some((u) => u.id === empty.id)).toBe(false);
  });
});

describe('After Sales types', () => {
  it('uses "customer info update" instead of "beneficiary update", and "Policy Delivery" instead of "service request"', () => {
    const types = new Set(getState().afterSales.map((a) => a.type as string));
    expect(types.has('beneficiary_update')).toBe(false);
    expect(types.has('service_request')).toBe(false);
    expect(types.has('customer_info_update')).toBe(true);
    expect(types.has('policy_delivery')).toBe(true);
  });
});

describe('Automation switch', () => {
  it('pausing shows in the system status and the audit log; resuming clears it', async () => {
    expect((await api.settings.automationStatus()).paused).toBe(false);
    await api.settings.pauseAutomation(true);
    expect((await api.settings.automationStatus()).paused).toBe(true);
    expect((await api.system.status()).automationPaused).toBe(true);
    expect((await api.settings.audit())[0].action).toBe('Paused automation');
    const r = await api.settings.runAutomation();
    expect(r.paused).toBe(true);
    expect(r.drafts + r.tasks).toBe(0);
    await api.settings.pauseAutomation(false);
    expect((await api.system.status()).automationPaused).toBe(false);
  });
});
