import { mockUser } from '@/data/mock/seed';
import { ApiError } from '@/services/http/errors';
import type { Api } from '@/services/contracts';
import type { Task } from '@/types';
import type { AppointmentStatus } from '@/types/domain';
import { addDays, daysFromToday, isValidISODate, todayManila } from '@/lib/manila';
import { uid } from '@/lib/utils';
import { mockSession, simulate } from './db';
import { mockClients } from './clients';
import { mockPolicies } from './policies';
import { mockPayments } from './payments';
import { mockLapses } from './lapses';
import { mockCelebrations } from './celebrations';
import { mockAfterSales } from './servicing';
import { invalid } from './common';
import { mockNewBusiness, mockPipeline } from './sales';
import { mockEmailCenter } from './emailCenter';
import { mockReports } from './reports';
import { mockClientUpdates } from './clientUpdates';
import { mockSettings } from './settings';
import { mockTwoFactor } from './twoFactor';
import { mockCalendar } from './calendar';
import { anticipatedLapseCount, clientIndex, computeCharts, computePanels, computeSummary, fullName, policyIndex, tasksDueCount } from './selectors';
import { getState, pendingApprovalCount, pushActivity } from './store';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEMO_FUND_PRICES = {
  dates: [addDays(todayManila(), -2), addDays(todayManila(), -1)],
  groups: [
    { riskClass: 'Conservative', funds: [{ fundName: 'PRULink Money Market Fund', previousPrice: 1.30046, latestPrice: 1.30066, dailyChangePct: 0.02 }] },
    { riskClass: 'Moderate', funds: [{ fundName: 'PRULink Managed Fund', previousPrice: 3.35492, latestPrice: 3.35807, dailyChangePct: 0.09 }] },
    { riskClass: 'Aggressive', funds: [{ fundName: 'PRULink Equity Fund', previousPrice: 1.56609, latestPrice: 1.57447, dailyChangePct: 0.54 }, { fundName: 'PRULink Global Tech Navigator Fund', previousPrice: 1.47823, latestPrice: 1.44984, dailyChangePct: -1.92 }] },
  ],
  checkedAt: new Date().toISOString(),
  ok: true,
  message: null,
  sourceUrl: 'https://www.prulifeuk.com.ph/en/products/investment/prulink-funds/',
};
const notFound = (what: string) => new ApiError({ status: 404, code: 'not_found', message: `${what} was not found.` });

function findTask(id: string): Task {
  const t = getState().tasks.find((x) => x.id === id);
  if (!t) throw notFound('Task');
  return t;
}

const CLOSED: AppointmentStatus[] = ['done', 'cancelled', 'no_show'];
const STATUS_ACTIVITY: Record<AppointmentStatus, string> = { done: 'Completed', cancelled: 'Cancelled', no_show: 'No show', rescheduled: 'Rescheduled', scheduled: 'Reopened' };

/** Sets what happened (same rules as the Laravel TaskService::setAppointmentStatus). */
const setAppointmentStatus = (id: string, input: { status: AppointmentStatus; date?: string; time?: string }) =>
  simulate(() => {
    const a = getState().appointments.find((x) => x.id === id);
    if (!a) throw new ApiError({ status: 404, code: 'not_found', message: 'Appointment was not found.' });
    if (input.status === 'rescheduled') {
      const e: Record<string, string[]> = {};
      if (!input.date || !isValidISODate(input.date)) e.date = ['Choose the new date.'];
      else if (daysFromToday(input.date) < 0) e.date = ['Choose today or a future date.'];
      if (input.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)) e.time = ['Enter a valid time.'];
      if (Object.keys(e).length) throw invalid(e);
      a.date = input.date!;
      a.time = input.time || undefined;
    }
    const was = a.status ?? 'scheduled';
    a.status = input.status;
    a.completed = CLOSED.includes(input.status) || undefined;
    if (was !== input.status) pushActivity('task', `${STATUS_ACTIVITY[input.status]} ${a.type}: ${a.title}`);
    return { ...a };
  }, 200);

export const mockApi: Api = {
  auth: {
    me: () => simulate(() => (mockSession.isSignedIn() ? mockUser : null), 120),

    login: ({ email, password }) =>
      simulate(() => {
        const errors: Record<string, string[]> = {};
        if (!EMAIL_RE.test(email.trim())) errors.email = ['Enter a valid email address.'];
        if (password.length < 6) errors.password = ['Password must be at least 6 characters.'];
        if (Object.keys(errors).length) throw new ApiError({ status: 422, code: 'validation_failed', message: 'The given data was invalid.', errors });
        mockSession.signIn();
        return { ...mockUser, email: email.trim().toLowerCase() };
      }, 600),

    ...mockTwoFactor,

    logout: () =>
      simulate(() => {
        mockSession.signOut();
      }, 250),

  },

  calendar: mockCalendar,

  search: {
    // Searches the live mock data, so newly added clients/tasks are findable immediately.
    search: (query) =>
      simulate(() => {
        const q = query.trim().toLowerCase();
        if (!q) return [];
        const s = getState();
        const clients = clientIndex(s);
        const hits = [
          ...s.clients.filter((c) => `${fullName(c)} ${c.phone} ${c.email}`.toLowerCase().includes(q)).slice(0, 5).map((c) => ({ id: c.id, label: fullName(c), sublabel: `${c.status === 'prospect' ? 'Prospect' : 'Client'} · ${c.phone}`, group: 'Clients' as const, href: `/clients/${c.id}` })),
          ...s.policies
            .filter((p) => `${p.policyNumber} ${p.productName}`.toLowerCase().includes(q))
            .slice(0, 5)
            .map((p) => ({ id: p.id, label: p.policyNumber, sublabel: `${p.productName} · ${fullName(clients.get(p.ownerId)!)}`, group: 'Policies' as const, href: `/policies/${p.id}` })),
          ...s.tasks.filter((t) => `${t.title} ${t.clientName ?? ''}`.toLowerCase().includes(q)).slice(0, 5).map((t) => ({ id: t.id, label: t.title, sublabel: `Task · ${t.clientName ?? 'No client'}`, group: 'Tasks' as const, href: '/tasks' })),
        ];
        return hits;
      }, 80),
  },

  system: {
    status: () =>
      simulate(() => {
        const s = getState();
        return { automationPaused: s.automationPaused, pendingApprovals: pendingApprovalCount(), anticipatedLapses: anticipatedLapseCount(s, s.settings.automation.lapseThresholdDays), tasksDue: tasksDueCount(s) };
      }, 100),
  },

  dashboard: {
    summary: () => simulate(() => computeSummary(getState()), 350),
    panels: () => simulate(() => computePanels(getState()), 400),
    charts: () => simulate(() => computeCharts(getState()), 450),
  },

  tasks: {
    list: (params = {}) =>
      simulate(() => {
        const q = params.q?.trim().toLowerCase();
        const status = params.status ?? 'all';
        const list = getState()
          .tasks.filter((t) => status === 'all' || (status === 'pending' ? t.status === 'Pending' : t.status === 'Completed'))
          .filter((t) => !params.category || params.category === 'all' || t.category === params.category)
          .filter((t) => !params.priority || params.priority === 'all' || t.priority === params.priority)
          .filter((t) => !q || `${t.title} ${t.clientName ?? ''}`.toLowerCase().includes(q));
        return list.sort((a, b) => (status === 'completed' ? b.dueDate.localeCompare(a.dueDate) : a.dueDate.localeCompare(b.dueDate) || (a.dueTime ?? '99').localeCompare(b.dueTime ?? '99')));
      }, 250),
    create: (input) =>
      simulate(() => {
        const task: Task = { id: uid('t'), status: 'Pending', ...input };
        getState().tasks.push(task);
        pushActivity('task', `New task created: ${task.title}`);
        return task;
      }, 300),
    complete: (id) =>
      simulate(() => {
        const t = findTask(id);
        t.status = 'Completed';
        pushActivity('task', `Completed task: ${t.title}`);
        return t;
      }, 200),
    reopen: (id) =>
      simulate(() => {
        const t = findTask(id);
        t.status = 'Pending';
        return t;
      }, 200),
    reschedule: (id, dueDate) =>
      simulate(() => {
        const t = findTask(id);
        if (daysFromToday(dueDate) < 0) throw new ApiError({ status: 422, code: 'validation_failed', message: 'The given data was invalid.', errors: { dueDate: ['Choose today or a future date.'] } });
        t.dueDate = dueDate;
        return t;
      }, 200),
    remove: (id) =>
      simulate(() => {
        findTask(id);
        const s = getState();
        s.tasks = s.tasks.filter((t) => t.id !== id);
      }, 200),
  },

  clients: mockClients,

  policies: mockPolicies,

  payments: mockPayments,
  lapses: mockLapses,
  celebrations: mockCelebrations,
  afterSales: mockAfterSales,
  newBusiness: mockNewBusiness,
  pipeline: mockPipeline,
  clientUpdates: mockClientUpdates,
  reports: mockReports,
  settings: mockSettings,

  // Offline demo: sample prices (the live app reads the real ones from Pru Life UK's website).
  fundPrices: {
    overview: () => simulate(() => DEMO_FUND_PRICES, 150),
    refresh: () => simulate(() => ({ ...DEMO_FUND_PRICES, checkedAt: new Date().toISOString() }), 300),
  },

  appointments: {
    create: (input) =>
      simulate(() => {
        const appt = { ...input, id: uid('a'), status: 'scheduled' as const };
        getState().appointments.push(appt);
        pushActivity('client', `${appt.type} scheduled with ${appt.clientName}`);
        return appt;
      }, 300),
    list: (params) =>
      simulate(() => {
        const q = (params?.q ?? '').trim().toLowerCase();
        const byName = new Map(getState().clients.map((c) => [fullName(c).toLowerCase(), c.id]));
        return getState()
          .appointments.map((a) => ({ ...a, clientId: a.clientId ?? byName.get(a.clientName.trim().toLowerCase()) }))
          .filter((a) => !q || `${a.title} ${a.clientName} ${a.type} ${a.detail ?? ''}`.toLowerCase().includes(q))
          .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '99').localeCompare(b.time ?? '99'));
      }, 150),
    complete: (id) => setAppointmentStatus(id, { status: 'done' }),
    reopen: (id) => setAppointmentStatus(id, { status: 'scheduled' }),
    setStatus: (id, input) => setAppointmentStatus(id, input),
    remove: (id) =>
      simulate(() => {
        const s = getState();
        const appt = s.appointments.find((a) => a.id === id);
        if (!appt) throw new ApiError({ status: 404, code: 'not_found', message: 'Appointment was not found.' });
        s.appointments = s.appointments.filter((a) => a.id !== id);
        pushActivity('client', `${appt.type} with ${appt.clientName} removed`);
      }, 200),
  },

  notifications: {
    list: () => simulate(() => getState().notifications, 150),
    markRead: (id) =>
      simulate(() => {
        const n = getState().notifications.find((x) => x.id === id);
        if (n) n.read = true;
      }, 80),
    markAllRead: () =>
      simulate(() => {
        getState().notifications.forEach((n) => (n.read = true));
      }, 100),
    dismiss: (id) =>
      simulate(() => {
        const s = getState();
        s.notifications = s.notifications.filter((n) => n.id !== id);
      }, 80),
  },

  email: {
    ...mockEmailCenter,
    // Prepares a draft only. Nothing is ever sent from the dashboard (BR-SAFE-02).
    prepareReminderDraft: (installmentId) =>
      simulate(() => {
        const s = getState();
        const inst = s.installments.find((i) => i.id === installmentId);
        if (!inst) throw notFound('Installment');
        const existing = s.drafts.find((d) => d.relatedInstallmentId === installmentId && d.status === 'pending_approval');
        if (existing) return existing; // duplicate prevention: one pending reminder per installment (BR-DUP-01)
        const owner = clientIndex(s).get(inst.ownerId)!;
        const policy = policyIndex(s).get(inst.policyId)!;
        const draft = { id: uid('draft'), clientId: owner.id, to: owner.email, subject: `Premium reminder for policy ${policy.policyNumber}`, status: 'pending_approval' as const, source: 'dashboard' as const, relatedInstallmentId: installmentId, createdAt: new Date().toISOString() };
        s.drafts.push(draft);
        pushActivity('email', `Premium reminder draft prepared for ${fullName(owner)} — awaiting your approval`);
        return draft;
      }, 350),
  },
};
