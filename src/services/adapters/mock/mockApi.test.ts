import { beforeEach, describe, expect, it } from 'vitest';
import { setClock } from '@/lib/manila';
import { isApiError } from '@/services/http/errors';
import { mockApi as api } from './index';
import { getState, resetStore } from './store';

beforeEach(() => {
  setClock(() => new Date('2026-11-26T02:00:00Z'));
  resetStore();
});

const rejects = async (p: Promise<unknown>) => (await p.then(() => null, (e) => e)) as unknown;

describe('tasks', () => {
  it('completing a task updates the dashboard figures and logs activity', async () => {
    const before = await api.dashboard.summary();
    const today = (await api.dashboard.panels()).tasksToday.find((t) => t.status === 'Pending')!;
    await api.tasks.complete(today.id);
    const after = await api.dashboard.summary();
    expect(after.tasks.dueToday).toBe(before.tasks.dueToday - 1);
    expect(getState().activities[0].message).toContain(today.title);
  });

  it('rescheduling into the past is rejected with a field error', async () => {
    const task = getState().tasks.find((t) => t.status === 'Pending')!;
    const err = (await rejects(api.tasks.reschedule(task.id, '2020-01-01'))) as Error;
    expect(isApiError(err) && err.status === 422 && err.isValidation).toBe(true);
  });

  it('deleting removes the task; unknown ids give a 404', async () => {
    const task = getState().tasks[0];
    await api.tasks.remove(task.id);
    expect(getState().tasks.find((t) => t.id === task.id)).toBeUndefined();
    const err = await rejects(api.tasks.remove(task.id));
    expect(isApiError(err) && err.status).toBe(404);
  });

  it('creating a task makes it appear in the right dashboard panel', async () => {
    const created = await api.tasks.create({ title: 'Call Maria about renewal', dueDate: '2026-11-26', priority: 'High', category: 'Follow-up' });
    const panels = await api.dashboard.panels();
    expect(panels.tasksToday.some((t) => t.id === created.id)).toBe(true);
  });
});

describe('clients (Quick Add)', () => {
  const input = { fullName: 'Juana Dela Cruz', email: 'juana@example.test', phone: '0917 555 0101', birthDate: '1990-05-05', status: 'prospect' as const };

  it('creates a client that is immediately searchable', async () => {
    await api.clients.quickCreate(input);
    const hits = await api.search.search('juana');
    expect(hits.some((h) => h.label === 'Juana Dela Cruz' && h.group === 'Clients')).toBe(true);
  });

  it('blocks duplicates by email or mobile (BR-CLI-03)', async () => {
    await api.clients.quickCreate(input);
    const sameEmail = await rejects(api.clients.quickCreate({ ...input, phone: '0917 555 0999' }));
    expect(isApiError(sameEmail) && sameEmail.status).toBe(409);
    const samePhone = await rejects(api.clients.quickCreate({ ...input, email: 'other@example.test' }));
    expect(isApiError(samePhone) && samePhone.code).toBe('duplicate');
  });

  it('prospects do not inflate the Total Clients KPI; active clients do', async () => {
    const before = (await api.dashboard.summary()).totalClients.value;
    await api.clients.quickCreate(input);
    expect((await api.dashboard.summary()).totalClients.value).toBe(before);
    await api.clients.quickCreate({ ...input, fullName: 'Pedro Penduko', email: 'pedro@example.test', phone: '0917 555 0102', status: 'active' });
    expect((await api.dashboard.summary()).totalClients.value).toBe(before + 1);
  });
});

// BR-SAFE-02 / BR-EML-01 / BR-DUP-01: the dashboard can only ever *prepare* a draft for approval.
describe('premium reminders', () => {
  it('creates a pending-approval draft, never a sent email', async () => {
    const row = (await api.dashboard.panels()).premiums[0];
    const before = (await api.system.status()).pendingApprovals;
    const sentBefore = getState().drafts.filter((d) => d.status === 'sent').length;
    const draft = await api.email.prepareReminderDraft(row.installmentId);
    expect(draft.status).toBe('pending_approval');
    expect(draft.sentAt).toBeUndefined();
    expect((await api.system.status()).pendingApprovals).toBe(before + 1);
    // Preparing a reminder must not send anything: the seeded history is the only "sent" email.
    expect(getState().drafts.filter((d) => d.status === 'sent')).toHaveLength(sentBefore);
  });

  it('is idempotent per installment — no duplicate drafts', async () => {
    const row = (await api.dashboard.panels()).premiums[0];
    const first = await api.email.prepareReminderDraft(row.installmentId);
    const second = await api.email.prepareReminderDraft(row.installmentId);
    expect(second.id).toBe(first.id);
    expect(getState().drafts.filter((d) => d.relatedInstallmentId === row.installmentId)).toHaveLength(1);
  });

  it('marks the row as drafted on the next dashboard load', async () => {
    const row = (await api.dashboard.panels()).premiums[0];
    await api.email.prepareReminderDraft(row.installmentId);
    const again = (await api.dashboard.panels()).premiums.find((p) => p.installmentId === row.installmentId)!;
    expect(again.reminderDraftId).toBeTruthy();
  });

  it('rejects unknown installments', async () => {
    const err = await rejects(api.email.prepareReminderDraft('nope'));
    expect(isApiError(err) && err.status).toBe(404);
  });
});

describe('notifications & system status', () => {
  it('derives notifications from data and supports read / read-all / dismiss', async () => {
    const list = await api.notifications.list();
    expect(list.length).toBeGreaterThan(0);
    const first = list.find((n) => !n.read)!;
    await api.notifications.markRead(first.id);
    expect((await api.notifications.list()).find((n) => n.id === first.id)!.read).toBe(true);
    await api.notifications.markAllRead();
    expect((await api.notifications.list()).every((n) => n.read)).toBe(true);
    await api.notifications.dismiss(first.id);
    expect((await api.notifications.list()).some((n) => n.id === first.id)).toBe(false);
  });

  it('system status reports lapse flags and due tasks from live data', async () => {
    const s = await api.system.status();
    expect(s.anticipatedLapses).toBeGreaterThan(0);
    expect(s.tasksDue).toBeGreaterThan(0);
    expect(s.automationPaused).toBe(false);
  });
});

describe('auth', () => {
  it('rejects a short password with a field error and accepts a valid login', async () => {
    const err = await rejects(api.auth.login({ email: 'a@b.ph', password: '123' }));
    expect(isApiError(err) && err.errors.password?.[0]).toMatch(/at least 6/);
    const user = await api.auth.login({ email: 'A@B.ph', password: '123456' });
    expect('email' in user && user.email).toBe('a@b.ph'); // demo mode never asks for a two-step code
  });

  it('logout clears the session and password reset never reveals whether the account exists', async () => {
    await api.auth.logout();
    expect(await api.auth.me()).toBeNull();
    await expect(api.auth.requestPasswordReset('nobody@nowhere.test')).resolves.toBeUndefined();
    await api.auth.login({ email: 'a@b.ph', password: '123456' });
    expect(await api.auth.me()).not.toBeNull();
  });
});
