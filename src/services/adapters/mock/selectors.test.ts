import { beforeEach, describe, expect, it } from 'vitest';
import { buildSeed, type SeedData } from '@/data/mock/seed';
import { diffDays, nextOccurrence, setClock, todayManila } from '@/lib/manila';
import { annualPremiumCents, installmentStatus, isOverdue } from '@/lib/premiums';
import { anticipatedLapseCount, computeCharts, computePanels, computeSummary, premiumsDue, upcomingEvents } from './selectors';

let data: SeedData;
let today: string;

beforeEach(() => {
  setClock(() => new Date('2026-11-26T02:00:00Z')); // 26 Nov 2026, 10:00 Manila
  today = todayManila();
  data = buildSeed();
});

const activePolicyIds = () => new Set(data.policies.filter((p) => p.status === 'in_force' || p.status === 'reinstated').map((p) => p.id));

describe('seed data integrity', () => {
  it('is deterministic', () => {
    // Activity timestamps come from the real clock ("2h ago"), so compare everything else.
    const stable = (d: SeedData) => JSON.stringify({ ...d, activities: d.activities.map((a) => a.message) });
    expect(stable(buildSeed())).toBe(stable(buildSeed()));
  });

  it('has realistic volume for list/pagination work (100+ clients)', () => {
    expect(data.clients.length).toBeGreaterThanOrEqual(100);
    expect(data.policies.length).toBeGreaterThan(100);
  });

  it('has unique ids and valid references', () => {
    for (const rows of [data.clients, data.policies, data.installments, data.tasks, data.opportunities]) {
      expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    }
    const clientIds = new Set(data.clients.map((c) => c.id));
    const policyIds = new Set(data.policies.map((p) => p.id));
    expect(data.policies.every((p) => clientIds.has(p.ownerId))).toBe(true);
    expect(data.installments.every((i) => policyIds.has(i.policyId) && clientIds.has(i.ownerId))).toBe(true);
    expect(data.policies.map((p) => p.policyNumber).length).toBe(new Set(data.policies.map((p) => p.policyNumber)).size); // BR-POL-02
  });

  it('exercises every premium status so each UI state is reachable', () => {
    const statuses = new Set(data.installments.map(installmentStatus));
    expect([...statuses].sort()).toEqual(['not_yet_due', 'overdue', 'paid', 'partial', 'pending_verification']);
  });

  it('uses synthetic contact details only', () => {
    expect(data.clients.every((c) => c.email.endsWith('@example.test'))).toBe(true);
  });
});

describe('computeSummary — figures are derived, not hardcoded', () => {
  it('counts clients (prospects excluded) and active policies', () => {
    const s = computeSummary(data, today);
    expect(s.totalClients.value).toBe(data.clients.filter((c) => c.status !== 'prospect').length);
    expect(s.activePolicies.value).toBe(activePolicyIds().size);
    expect(s.totalClients.previous).toBeLessThanOrEqual(s.totalClients.value);
  });

  it('total premiums = annualized premium of active policies only', () => {
    const expected = data.policies.filter((p) => activePolicyIds().has(p.id)).reduce((sum, p) => sum + annualPremiumCents(p.premiumCents, p.mode), 0);
    expect(computeSummary(data, today).totalPremiums.annualCents).toBe(expected);
  });

  it('overdue payments = past-due installments with a balance on active policies', () => {
    const active = activePolicyIds();
    const overdue = data.installments.filter((i) => active.has(i.policyId) && isOverdue(i));
    const s = computeSummary(data, today);
    expect(s.overduePayments.count).toBe(overdue.length);
    expect(s.overduePayments.count).toBeGreaterThan(0);
    expect(s.overduePayments.amountCents).toBeGreaterThan(0);
  });

  it('pending payments never double-count overdue installments', () => {
    const active = activePolicyIds();
    const pending = data.installments.filter((i) => {
      if (!active.has(i.policyId)) return false;
      const st = installmentStatus(i);
      return st === 'pending_verification' || ((st === 'not_yet_due' || st === 'partial') && !isOverdue(i) && diffDays(today, i.dueDate) <= 30);
    });
    const s = computeSummary(data, today);
    expect(s.pendingPayments.count).toBe(pending.length);
    expect(pending.some(isOverdue)).toBe(false);
  });

  it('upcoming birthdays/renewals fall within the next 30 days (inclusive of today)', () => {
    const expectedBirthdays = data.clients.filter((c) => c.status !== 'inactive').filter((c) => diffDays(today, nextOccurrence(c.birthDate, today).date) <= 30).length;
    const s = computeSummary(data, today);
    expect(s.upcomingBirthdays.count).toBe(expectedBirthdays);
    expect(s.upcomingBirthdays.count).toBeGreaterThan(0);
  });

  it('task counts match the task list', () => {
    const s = computeSummary(data, today);
    expect(s.tasks.dueToday).toBe(data.tasks.filter((t) => t.status === 'Pending' && t.dueDate === today).length);
    expect(s.tasks.overdue).toBe(data.tasks.filter((t) => t.status === 'Pending' && t.dueDate < today).length);
  });

  it('sales attainment is APE issued this month ÷ target', () => {
    const s = computeSummary(data, today);
    const monthApe = data.policies.filter((p) => p.issueDate.startsWith('2026-11') && p.issueDate <= today).reduce((sum, p) => sum + annualPremiumCents(p.premiumCents, p.mode), 0);
    expect(s.sales.apeThisMonthCents).toBe(monthApe);
    expect(s.sales.attainmentPct).toBe(Math.round((monthApe / s.sales.targetCents) * 100));
  });

  it('changes when the underlying data changes (proves nothing is hardcoded)', () => {
    const before = computeSummary(data, today);
    data.tasks.filter((t) => t.status === 'Pending' && t.dueDate === today).forEach((t) => (t.status = 'Completed'));
    data.clients.push({ ...data.clients[0], id: 'c_new', status: 'active', clientSince: today });
    const after = computeSummary(data, today);
    expect(after.tasks.dueToday).toBe(0);
    expect(after.totalClients.value).toBe(before.totalClients.value + 1);
  });
});

describe('lapse monitoring (flag only)', () => {
  it('counts policies ≥ 5 days past due and never changes policy status', () => {
    const statusesBefore = JSON.stringify(data.policies.map((p) => p.status));
    const n = anticipatedLapseCount(data, 5);
    expect(n).toBeGreaterThan(0);
    expect(anticipatedLapseCount(data, 5000)).toBe(0);
    expect(JSON.stringify(data.policies.map((p) => p.status))).toBe(statusesBefore); // BR-SAFE-01
    // Policies whose status is already lapsed aren't re-flagged.
    expect(anticipatedLapseCount({ ...data, policies: data.policies.map((p) => ({ ...p, status: 'lapsed' as const })) }, 5)).toBe(0);
  });
});

describe('panels', () => {
  it('splits tasks into today and overdue correctly, sorted', () => {
    const p = computePanels(data, today);
    expect(p.tasksToday.every((t) => t.dueDate === today)).toBe(true);
    expect(p.tasksOverdue.every((t) => t.status === 'Pending' && t.dueDate < today)).toBe(true);
    const dates = p.tasksOverdue.map((t) => t.dueDate);
    expect(dates).toEqual([...dates].sort());
  });

  it('upcoming premiums exclude paid / awaiting-verification and are ordered by due date', () => {
    const rows = premiumsDue(data, 14, today);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.status !== 'paid' && r.status !== 'pending_verification')).toBe(true);
    expect(rows.map((r) => r.dueDate)).toEqual([...rows.map((r) => r.dueDate)].sort());
    expect(rows.every((r) => r.amountCents > 0)).toBe(true);
  });

  it('events are within the window, sorted, and anniversaries skip the issue year', () => {
    const ev = upcomingEvents(data, 14, today);
    expect(ev.every((e) => diffDays(today, e.date) >= 0 && diffDays(today, e.date) <= 14)).toBe(true);
    expect(ev.map((e) => e.date)).toEqual([...ev.map((e) => e.date)].sort());
    const policies = new Map(data.policies.map((p) => [`anniv_${p.id}`, p]));
    ev.filter((e) => e.type === 'Policy Anniversary').forEach((e) => {
      const p = policies.get(e.id)!;
      expect(nextOccurrence(p.issueDate, today).count).toBeGreaterThanOrEqual(1);
    });
  });

  it('pipeline summary covers each stage and sums to the opportunity count', () => {
    const p = computePanels(data, today).pipeline;
    expect(p.map((s) => s.stage)).toEqual(['lead', 'initial_contact', 'needs_analysis', 'presentation', 'follow_up', 'application', 'closed_won']);
    expect(p.reduce((s, x) => s + x.count, 0)).toBe(data.opportunities.filter((o) => o.stage !== 'closed_lost').length);
  });
});

describe('charts', () => {
  it('client growth is cumulative and ends at the current client count', () => {
    const g = computeCharts(data, today).clientGrowth;
    expect(g).toHaveLength(12);
    g.forEach((pt, i) => i > 0 && expect(pt.totalClients).toBeGreaterThanOrEqual(g[i - 1].totalClients));
    expect(g.at(-1)!.totalClients).toBe(data.clients.filter((c) => c.status !== 'prospect' && c.clientSince <= today).length);
  });

  it('policy distribution adds up to active policies', () => {
    const d = computeCharts(data, today).policyDistribution;
    expect(d.reduce((s, x) => s + x.count, 0)).toBe(computeSummary(data, today).activePolicies.value);
  });

  it('monthly sales: six months, current month matches the KPI', () => {
    const m = computeCharts(data, today).monthlySales;
    expect(m).toHaveLength(6);
    expect(m.at(-1)!.apeCents).toBe(computeSummary(data, today).sales.apeThisMonthCents);
  });

  it('task completion covers four weeks and counts each task once', () => {
    const t = computeCharts(data, today).taskCompletion;
    expect(t).toHaveLength(4);
    const counted = t.reduce((s, w) => s + w.completed + w.pending, 0);
    expect(counted).toBeLessThanOrEqual(data.tasks.length);
  });
});
