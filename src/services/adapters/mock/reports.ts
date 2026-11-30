// Mock Reports. Every figure is computed from the current data, never hardcoded.
import type { ReportsApi } from '@/services/contracts';
import type { Installment, OpportunityStage, PolicyStatus } from '@/types/domain';
import type { ReportData } from '@/types/modules';
import { addMonths, endOfMonth, monthKey, monthLabel, startOfMonth, todayManila } from '@/lib/manila';
import { annualPremiumCents, balanceCents, isOverdue, verifiedCents } from '@/lib/premiums';
import { isActivePolicy } from '@/lib/policyRules';
import { POLICY_STATUS_LABEL } from '@/types/dashboard';
import { simulate } from './db';
import { getState } from './store';

const STAGE_LABEL: Record<OpportunityStage, string> = { lead: 'Lead', initial_contact: 'Initial contact', needs_analysis: 'Needs analysis', presentation: 'Presentation', follow_up: 'Follow-up', application: 'Application', closed_won: 'Closed won', closed_lost: 'Closed lost' };

export function computeReport(months: 3 | 6 | 12): ReportData {
  const s = getState();
  const today = todayManila();
  const from = startOfMonth(addMonths(today, -(months - 1)));
  const to = endOfMonth(today);
  const inRange = (d: string) => d >= from && d <= to;
  const target = s.settings.targets.monthlyApeCents;

  const issued = s.policies.filter((p) => inRange(p.issueDate) && p.status !== 'declined' && p.status !== 'cancelled');
  const active = new Set(s.policies.filter((p) => isActivePolicy(p.status)).map((p) => p.id));
  const live: Installment[] = s.installments.filter((i) => active.has(i.policyId));

  const dueSoFar = live.filter((i) => i.dueDate >= from && i.dueDate <= today);
  const dueTotal = dueSoFar.reduce((sum, i) => sum + i.amountCents, 0);
  const collected = dueSoFar.reduce((sum, i) => sum + Math.min(i.amountCents, verifiedCents(i)), 0);

  const won = s.opportunities.filter((o) => o.stage === 'closed_won').length;
  const lost = s.opportunities.filter((o) => o.stage === 'closed_lost').length;

  const keys = Array.from({ length: months }, (_, k) => monthKey(addMonths(today, -(months - 1 - k))));
  const salesByMonth = keys.map((k) => ({ month: monthLabel(k), apeCents: issued.filter((p) => monthKey(p.issueDate) === k).reduce((sum, p) => sum + annualPremiumCents(p.premiumCents, p.mode), 0), targetCents: target }));
  const collectionsByMonth = keys.map((k) => ({
    month: monthLabel(k),
    dueCents: live.filter((i) => monthKey(i.dueDate) === k && i.dueDate <= today).reduce((sum, i) => sum + i.amountCents, 0),
    collectedCents: live.flatMap((i) => i.payments).filter((p) => p.verified && monthKey(p.date) === k).reduce((sum, p) => sum + p.amountCents, 0),
  }));

  const statusCount = new Map<PolicyStatus, number>();
  s.policies.forEach((p) => statusCount.set(p.status, (statusCount.get(p.status) ?? 0) + 1));

  const stages = Object.keys(STAGE_LABEL) as OpportunityStage[];
  const products = new Map<string, { count: number; apeCents: number }>();
  s.policies.filter((p) => isActivePolicy(p.status)).forEach((p) => {
    const cur = products.get(p.productName) ?? { count: 0, apeCents: 0 };
    products.set(p.productName, { count: cur.count + 1, apeCents: cur.apeCents + annualPremiumCents(p.premiumCents, p.mode) });
  });

  return {
    range: { from, to },
    kpis: {
      apeIssuedCents: issued.reduce((sum, p) => sum + annualPremiumCents(p.premiumCents, p.mode), 0),
      newPolicies: issued.length,
      newClients: s.clients.filter((c) => !c.archivedAt && c.status !== 'prospect' && inRange(c.clientSince)).length,
      collectionRate: dueTotal ? Math.round((collected / dueTotal) * 100) : 0,
      overdueCents: live.filter(isOverdue).reduce((sum, i) => sum + balanceCents(i), 0),
      lapsedPolicies: s.policies.filter((p) => p.status === 'lapsed').length,
      winRate: won + lost ? Math.round((won / (won + lost)) * 100) : 0,
      tasksCompleted: s.tasks.filter((t) => t.status === 'Completed' && inRange(t.dueDate)).length,
    },
    salesByMonth,
    collectionsByMonth,
    policiesByStatus: [...statusCount.entries()].map(([status, count]) => ({ status, label: POLICY_STATUS_LABEL[status], count })).sort((a, b) => b.count - a.count),
    pipelineByStage: stages.map((stage) => {
      const list = s.opportunities.filter((o) => o.stage === stage);
      return { stage, label: STAGE_LABEL[stage], count: list.length, valueCents: list.reduce((sum, o) => sum + o.expectedPremiumCents, 0) };
    }),
    topProducts: [...products.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.apeCents - a.apeCents).slice(0, 5),
  };
}

export const mockReports: ReportsApi = {
  overview: (months) => simulate(() => computeReport(months), 450),
};
