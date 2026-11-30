import type { Activity, Task, UpcomingEvent } from '@/types';
import type { OpportunityStage, PaymentMode, PolicyStatus, PremiumStatus, ProductType } from '@/types/domain';

/**
 * KPI definitions (documented so the numbers are auditable, not magic):
 *  - totalClients:     clients with status active/inactive (prospects excluded). `previous` = same at end of last month.
 *  - activePolicies:   policies In Force / Reinstated. `previous` = those issued on or before the end of last month.
 *  - totalPremiums:    annualized premium (APE) of all active policies; `collectedThisMonthCents` = payments dated this month.
 *  - pendingPayments:  unpaid/partial installments due within 30 days + payments received but awaiting verification.
 *  - overduePayments:  installments past due with a balance (partial payments included).
 *  - upcomingRenewals: policy anniversaries (renewal dates) in the next 30 days.
 *  - upcomingBirthdays:client birthdays in the next 30 days.
 *  - tasks:            due today / overdue (pending, due before today).
 *  - sales:            APE of policies issued this month vs target; year-to-date likewise.
 */
export interface DashboardSummary {
  generatedAt: string;
  totalClients: { value: number; previous: number };
  activePolicies: { value: number; previous: number };
  totalPremiums: { annualCents: number; collectedThisMonthCents: number };
  pendingPayments: { count: number; amountCents: number };
  overduePayments: { count: number; amountCents: number };
  upcomingRenewals: { count: number };
  upcomingBirthdays: { count: number };
  tasks: { dueToday: number; overdue: number; completedToday: number };
  sales: { apeThisMonthCents: number; targetCents: number; attainmentPct: number; ytdCents: number; ytdTargetCents: number };
}

export interface PremiumDueRow {
  installmentId: string;
  clientId: string;
  clientName: string;
  policyNumber: string;
  productName: string;
  mode: PaymentMode;
  /** Outstanding amount (balance) in centavos. */
  amountCents: number;
  dueDate: string;
  status: PremiumStatus;
  /** Set once a reminder draft was prepared; it still needs the advisor's approval before anything is sent. */
  reminderDraftId?: string;
}

export interface PipelineStageSummary {
  stage: OpportunityStage;
  label: string;
  count: number;
  valueCents: number;
}

export interface DashboardPanels {
  tasksToday: Task[];
  tasksOverdue: Task[];
  events: UpcomingEvent[];
  premiums: PremiumDueRow[];
  activities: Activity[];
  pipeline: PipelineStageSummary[];
}

export interface ClientGrowthPoint { month: string; newClients: number; totalClients: number }
export interface PolicyDistributionSlice { type: ProductType; label: string; count: number }
export interface MonthlySalesPoint { month: string; apeCents: number; targetCents: number }
export interface TaskCompletionPoint { week: string; completed: number; pending: number }

export interface DashboardCharts {
  clientGrowth: ClientGrowthPoint[];
  policyDistribution: PolicyDistributionSlice[];
  monthlySales: MonthlySalesPoint[];
  taskCompletion: TaskCompletionPoint[];
}

export const POLICY_STATUS_LABEL: Record<PolicyStatus, string> = {
  pending: 'Pending',
  in_force: 'In force',
  lapsed: 'Lapsed',
  reinstated: 'Reinstated',
  surrendered: 'Surrendered',
  matured: 'Matured',
  cancelled: 'Cancelled',
  declined: 'Declined',
};
