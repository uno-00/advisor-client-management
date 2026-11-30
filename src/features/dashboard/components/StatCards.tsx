import { Link } from 'react-router-dom';
import {
  AlertOctagon,
  ArrowDownRight,
  ArrowUpRight,
  Cake,
  FileCheck2,
  ListChecks,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Feedback';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { cn, formatNumber } from '@/lib/utils';
import { formatPeso, formatPesoCompact } from '@/lib/money';
import type { DashboardSummary } from '@/types/dashboard';

interface Kpi {
  key: string;
  label: string;
  value: string;
  sub: string;
  icon: LucideIcon;
  tone: string;
  href: string;
  /** Change vs last month, with whether an increase is good (clients/policies) or bad. */
  delta?: { diff: number; goodWhen: 'up' | 'down' };
  progress?: number;
  danger?: boolean;
}

/** Builds the six KPI cards from the API summary. All figures are server-derived; nothing is hardcoded.
 *  Pending Payments, Upcoming Renewals and Sales Performance were removed at the advisor's request; those
 *  figures are still on Premium Payments, Greetings/Updates and Reports. */
export function buildKpis(s: DashboardSummary): Kpi[] {
  return [
    { key: 'clients', label: 'Total Clients', value: formatNumber(s.totalClients.value), sub: 'vs. last month', icon: Users, tone: 'bg-navy-50 text-navy-600', href: '/clients', delta: { diff: s.totalClients.value - s.totalClients.previous, goodWhen: 'up' } },
    { key: 'policies', label: 'Active Policies', value: formatNumber(s.activePolicies.value), sub: 'vs. last month', icon: FileCheck2, tone: 'bg-navy-50 text-navy-600', href: '/policies', delta: { diff: s.activePolicies.value - s.activePolicies.previous, goodWhen: 'up' } },
    { key: 'premiums', label: 'Total Premiums', value: formatPesoCompact(s.totalPremiums.annualCents), sub: `${formatPeso(s.totalPremiums.collectedThisMonthCents)} collected this month`, icon: Wallet, tone: 'bg-emerald-50 text-emerald-700', href: '/payments' },
    { key: 'overdue', label: 'Overdue Payments', value: formatNumber(s.overduePayments.count), sub: `${formatPeso(s.overduePayments.amountCents)} past due`, icon: AlertOctagon, tone: 'bg-red-50 text-red-600', href: '/payments?status=overdue', danger: s.overduePayments.count > 0 },
    { key: 'birthdays', label: 'Upcoming Birthdays', value: formatNumber(s.upcomingBirthdays.count), sub: 'next 30 days', icon: Cake, tone: 'bg-gold-50 text-gold-600', href: '/birthdays' },
    { key: 'tasks', label: 'Tasks & Follow-ups', value: formatNumber(s.tasks.dueToday), sub: `due today · ${s.tasks.overdue} overdue`, icon: ListChecks, tone: 'bg-navy-50 text-navy-600', href: '/tasks', danger: s.tasks.overdue > 0 },
  ];
}

function Delta({ diff, goodWhen }: { diff: number; goodWhen: 'up' | 'down' }) {
  if (diff === 0) return <span className="text-xs text-slate-400">No change</span>;
  const up = diff > 0;
  const good = (up && goodWhen === 'up') || (!up && goodWhen === 'down');
  const Arrow = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-xs font-semibold', good ? 'text-emerald-600' : 'text-red-600')}>
      <Arrow className="h-3.5 w-3.5" aria-hidden />
      {Math.abs(diff)}
      <span className="sr-only">{up ? ' more' : ' fewer'} than last month</span>
    </span>
  );
}

interface StatCardsProps {
  summary?: DashboardSummary;
  loading: boolean;
  error?: boolean;
  onRetry?: () => void;
}

export function StatCards({ summary, loading, error, onRetry }: StatCardsProps) {
  const grid = 'grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3';

  if (error) return <Card><ErrorState inline title="Couldn't load your key figures" description="Your data is safe. Check your connection and try again." onRetry={onRetry} /></Card>;

  if (loading || !summary) {
    return (
      <div className={grid} aria-busy="true">
        {Array.from({ length: 6 }).map((_, i) => (
          <Card key={i} className="p-4 sm:p-5">
            <Skeleton className="h-9 w-9 rounded-lg" />
            <Skeleton className="mt-4 h-7 w-20" />
            <Skeleton className="mt-2 h-3 w-32" />
          </Card>
        ))}
      </div>
    );
  }

  return (
    <div className={grid}>
      {buildKpis(summary).map((k, i, all) => {
        const Icon = k.icon;
        return (
          <Link key={k.key} to={k.href} className={cn('group block focus-visible:outline-none', all.length % 2 === 1 && i === all.length - 1 && 'col-span-2 md:col-span-1')}>
            <Card className="h-full p-4 transition-all duration-150 group-hover:-translate-y-0.5 group-hover:border-navy-200 group-hover:shadow-pop group-focus-visible:ring-2 group-focus-visible:ring-gold-400 sm:p-5">
              <div className="flex items-start justify-between">
                <div className={cn('flex h-9 w-9 items-center justify-center rounded-lg', k.tone)}>
                  <Icon className="h-[18px] w-[18px]" aria-hidden />
                </div>
                {k.delta && <Delta {...k.delta} />}
              </div>
              <p className={cn('mt-4 text-2xl font-semibold tracking-tight tabular-nums sm:text-[28px]', k.danger ? 'text-red-600' : 'text-slate-900')}>{k.value}</p>
              <p className="mt-0.5 text-[13px] font-medium text-slate-600">{k.label}</p>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{k.sub}</p>
              {k.progress !== undefined && (
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={Math.min(k.progress, 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Monthly target attainment">
                  <div className="h-full rounded-full bg-teal-600" style={{ width: `${Math.min(k.progress, 100)}%` }} />
                </div>
              )}
            </Card>
          </Link>
        );
      })}
    </div>
  );
}
