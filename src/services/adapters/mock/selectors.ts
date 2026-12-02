// Pure derivations over the mock data set. These are the *definitions* of every dashboard figure
// (see types/dashboard.ts) — the UI never computes or hardcodes statistics.
import type { SeedData } from '@/data/mock/seed';
import type { Task, UpcomingEvent } from '@/types';
import type { Client, Installment, Opportunity, OpportunityStage, Policy, ProductType } from '@/types/domain';
import type {
  ClientGrowthPoint,
  DashboardCharts,
  DashboardPanels,
  DashboardSummary,
  MonthlySalesPoint,
  PipelineStageSummary,
  PolicyDistributionSlice,
  PremiumDueRow,
  TaskCompletionPoint,
} from '@/types/dashboard';
import { addDays, addMonths, daysFromToday, diffDays, endOfMonth, monthKey, monthLabel, nextOccurrence, startOfMonth, todayManila } from '@/lib/manila';
import { annualPremiumCents, balanceCents, daysOverdue, installmentStatus, isOverdue, owesPremiums, paidCents } from '@/lib/premiums';

/** Settings placeholder until the Settings module owns targets (monthly APE target, centavos). */
export const DEFAULT_MONTHLY_TARGET_CENTS = 1_200_000_00;
/** Days past due before a policy counts as an anticipated lapse (confirmed: 5, BR-LAP-02). Configurable in Settings later. */
export const DEFAULT_LAPSE_DAYS = 5;

const isActivePolicy = (p: Policy) => p.status === 'in_force' || p.status === 'reinstated';
const isClientRecord = (c: Client) => !c.archivedAt && c.status !== 'prospect';
export const fullName = (c: Pick<Client, 'firstName' | 'lastName'>) => `${c.firstName} ${c.lastName}`;

export function clientIndex(data: SeedData) {
  return new Map(data.clients.map((c) => [c.id, c]));
}
export function policyIndex(data: SeedData) {
  return new Map(data.policies.map((p) => [p.id, p]));
}

/** Installments that belong to active policies (lapsed/cancelled policies are not collected). */
function liveInstallments(data: SeedData): Installment[] {
  const active = new Set(data.policies.filter(isActivePolicy).map((p) => p.id));
  return data.installments.filter((i) => active.has(i.policyId));
}

export function anticipatedLapseCount(data: SeedData, lapseDays = DEFAULT_LAPSE_DAYS): number {
  const owing = new Set(data.policies.filter((p) => isActivePolicy(p) && owesPremiums(p)).map((p) => p.id));
  const lapsingPolicies = new Set(liveInstallments(data).filter((i) => owing.has(i.policyId)).filter((i) => isOverdue(i) && daysOverdue(i) >= lapseDays).map((i) => i.policyId));
  return lapsingPolicies.size;
}

/** The advisor's monthly APE target from Settings (falls back to the placeholder). */
export const targetForMonth = (data: SeedData) => data.settings?.targets.monthlyApeCents ?? DEFAULT_MONTHLY_TARGET_CENTS;

/** APE (centavos) of policies issued within [from, to]. */
function apeIssued(data: SeedData, from: string, to: string): number {
  return data.policies.filter((p) => p.issueDate >= from && p.issueDate <= to && p.status !== 'declined' && p.status !== 'cancelled').reduce((s, p) => s + annualPremiumCents(p.premiumCents, p.mode), 0);
}

export function computeSummary(data: SeedData, today = todayManila()): DashboardSummary {
  const lastMonthEnd = addDays(startOfMonth(today), -1);
  const monthStart = startOfMonth(today);
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const live = liveInstallments(data);
  const activePolicies = data.policies.filter(isActivePolicy);

  // Pending: unpaid/partial due in the next 30 days (not yet overdue) + received-but-unverified payments.
  const pending = live.filter((i) => {
    const s = installmentStatus(i);
    if (s === 'pending_verification') return true;
    return (s === 'not_yet_due' || s === 'partial') && !isOverdue(i) && diffDays(today, i.dueDate) <= 30;
  });
  const overdue = live.filter(isOverdue);

  const collectedThisMonth = data.installments.flatMap((i) => i.payments).filter((p) => p.date >= monthStart && p.date <= today).reduce((s, p) => s + p.amountCents, 0);

  const within30 = (iso: string) => {
    const n = daysFromToday(iso);
    return n >= 0 && n <= 30;
  };
  const birthdays = data.clients.filter((c) => !c.archivedAt && c.status !== 'inactive' && !!c.birthDate && within30(nextOccurrence(c.birthDate, today).date)).length;
  const renewals = activePolicies.filter((p) => {
    const occ = nextOccurrence(p.issueDate, today);
    return occ.count >= 1 && within30(occ.date);
  }).length;

  const monthApe = apeIssued(data, monthStart, today);
  const target = targetForMonth(data);
  const monthsElapsed = Number(today.slice(5, 7));
  const ytd = apeIssued(data, yearStart, today);
  const ytdTarget = target * monthsElapsed;

  return {
    generatedAt: new Date().toISOString(),
    totalClients: {
      value: data.clients.filter(isClientRecord).length,
      previous: data.clients.filter((c) => isClientRecord(c) && c.clientSince <= lastMonthEnd).length,
    },
    activePolicies: { value: activePolicies.length, previous: activePolicies.filter((p) => p.issueDate <= lastMonthEnd).length },
    totalPremiums: { annualCents: activePolicies.reduce((s, p) => s + annualPremiumCents(p.premiumCents, p.mode), 0), collectedThisMonthCents: collectedThisMonth },
    pendingPayments: {
      count: pending.length,
      amountCents: pending.reduce((s, i) => s + (installmentStatus(i) === 'pending_verification' ? paidCents(i) : balanceCents(i)), 0),
    },
    overduePayments: { count: overdue.length, amountCents: overdue.reduce((s, i) => s + balanceCents(i), 0) },
    upcomingRenewals: { count: renewals },
    upcomingBirthdays: { count: birthdays },
    tasks: {
      dueToday: data.tasks.filter((t) => t.status === 'Pending' && t.dueDate === today).length,
      overdue: data.tasks.filter((t) => t.status === 'Pending' && t.dueDate < today).length,
      completedToday: data.tasks.filter((t) => t.status === 'Completed' && t.dueDate === today).length,
    },
    sales: {
      apeThisMonthCents: monthApe,
      targetCents: target,
      attainmentPct: target > 0 ? Math.round((monthApe / target) * 100) : 0,
      ytdCents: ytd,
      ytdTargetCents: ytdTarget,
    },
  };
}

const STAGE_LABEL: Record<OpportunityStage, string> = {
  lead: 'Lead',
  initial_contact: 'Initial Contact',
  needs_analysis: 'Needs Analysis',
  presentation: 'Presentation',
  follow_up: 'Follow-up',
  application: 'Application',
  closed_won: 'Closed Won',
  closed_lost: 'Closed Lost',
};
export const stageLabel = (s: OpportunityStage) => STAGE_LABEL[s];

export function pipelineSummary(opps: Opportunity[]): PipelineStageSummary[] {
  const order: OpportunityStage[] = ['lead', 'initial_contact', 'needs_analysis', 'presentation', 'follow_up', 'application', 'closed_won'];
  return order.map((stage) => {
    const items = opps.filter((o) => o.stage === stage);
    return { stage, label: STAGE_LABEL[stage], count: items.length, valueCents: items.reduce((s, o) => s + o.expectedPremiumCents, 0) };
  });
}

export function upcomingEvents(data: SeedData, days = 14, today = todayManila()): UpcomingEvent[] {
  const events: UpcomingEvent[] = [];
  data.clients
    .filter((c) => !c.archivedAt && c.status !== 'inactive' && !!c.birthDate)
    .forEach((c) => {
      const occ = nextOccurrence(c.birthDate, today);
      if (diffDays(today, occ.date) <= days) events.push({ id: `bday_${c.id}`, type: 'Birthday', title: `Turns ${occ.count}`, clientName: fullName(c), date: occ.date });
    });
  const clients = clientIndex(data);
  data.policies.filter(isActivePolicy).forEach((p) => {
    const occ = nextOccurrence(p.issueDate, today);
    const owner = clients.get(p.ownerId);
    if (occ.count >= 1 && owner && diffDays(today, occ.date) <= days) {
      events.push({ id: `anniv_${p.id}`, type: 'Policy Anniversary', title: `${occ.count}${ordinal(occ.count)} policy anniversary`, clientName: fullName(owner), date: occ.date, detail: `${p.productName} · ${p.policyNumber}` });
    }
  });
  data.appointments.filter((a) => !a.completed && daysFromToday(a.date) >= 0 && diffDays(today, a.date) <= days).forEach((a) => events.push({ id: a.id, type: a.type, title: a.title, clientName: a.clientName, date: a.date, detail: a.detail }));
  return events.sort((a, b) => a.date.localeCompare(b.date) || a.clientName.localeCompare(b.clientName));
}

function ordinal(n: number) {
  const v = n % 100;
  if (v >= 11 && v <= 13) return 'th';
  return ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
}

export function premiumsDue(data: SeedData, windowDays = 14, today = todayManila()): PremiumDueRow[] {
  const clients = clientIndex(data);
  const policies = policyIndex(data);
  const draftByInstallment = new Map(data.drafts.filter((d) => d.status === 'pending_approval' && d.relatedInstallmentId).map((d) => [d.relatedInstallmentId!, d.id]));
  return liveInstallments(data)
    .filter((i) => {
      const s = installmentStatus(i);
      if (s === 'paid' || s === 'pending_verification') return false;
      return isOverdue(i) || diffDays(today, i.dueDate) <= windowDays;
    })
    .map((i): PremiumDueRow => {
      const p = policies.get(i.policyId)!;
      const c = clients.get(i.ownerId)!;
      return { installmentId: i.id, clientId: c.id, clientName: fullName(c), policyNumber: p.policyNumber, productName: p.productName, mode: p.mode, amountCents: balanceCents(i), dueDate: i.dueDate, status: installmentStatus(i), reminderDraftId: draftByInstallment.get(i.id) };
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

export function computePanels(data: SeedData, today = todayManila()): DashboardPanels {
  const byDue = (a: Task, b: Task) => a.dueDate.localeCompare(b.dueDate) || (a.dueTime ?? '99').localeCompare(b.dueTime ?? '99');
  return {
    tasksToday: data.tasks.filter((t) => t.dueDate === today).sort(byDue),
    tasksOverdue: data.tasks.filter((t) => t.status === 'Pending' && t.dueDate < today).sort(byDue),
    events: upcomingEvents(data, 14, today).slice(0, 8),
    premiums: premiumsDue(data, 14, today).slice(0, 8),
    activities: [...data.activities].sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, 8),
    pipeline: pipelineSummary(data.opportunities),
  };
}

const PRODUCT_LABEL: Record<ProductType, string> = { life: 'Life Insurance', investment_linked: 'Investment-Linked', health: 'Health', education: 'Education', other: 'Other' };

export function computeCharts(data: SeedData, today = todayManila()): DashboardCharts {
  // Client growth: last 12 months, cumulative client records by join date.
  const clientGrowth: ClientGrowthPoint[] = Array.from({ length: 12 }, (_, k) => {
    const first = startOfMonth(addMonths(today, k - 11));
    const last = endOfMonth(first);
    const records = data.clients.filter(isClientRecord);
    return { month: monthLabel(monthKey(first)), newClients: records.filter((c) => c.clientSince >= first && c.clientSince <= last).length, totalClients: records.filter((c) => c.clientSince <= last).length };
  });

  const counts = new Map<ProductType, number>();
  data.policies.filter(isActivePolicy).forEach((p) => counts.set(p.productType, (counts.get(p.productType) ?? 0) + 1));
  const policyDistribution: PolicyDistributionSlice[] = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([type, count]) => ({ type, label: PRODUCT_LABEL[type], count }));

  const monthlySales: MonthlySalesPoint[] = Array.from({ length: 6 }, (_, k) => {
    const first = startOfMonth(addMonths(today, k - 5));
    return { month: monthLabel(monthKey(first)), apeCents: apeIssued(data, first, endOfMonth(first)), targetCents: targetForMonth(data) };
  });

  // Task completion: the last 4 weeks (rolling, ending today), by due date.
  const taskCompletion: TaskCompletionPoint[] = Array.from({ length: 4 }, (_, k) => {
    const end = addDays(today, -7 * (3 - k));
    const start = addDays(end, -6);
    const inWeek = data.tasks.filter((t) => t.dueDate >= start && t.dueDate <= end);
    return { week: `Wk ${k + 1}`, completed: inWeek.filter((t) => t.status === 'Completed').length, pending: inWeek.filter((t) => t.status !== 'Completed').length };
  });

  return { clientGrowth, policyDistribution, monthlySales, taskCompletion };
}

export function tasksDueCount(data: SeedData, today = todayManila()): number {
  return data.tasks.filter((t) => t.status === 'Pending' && t.dueDate <= today).length;
}
