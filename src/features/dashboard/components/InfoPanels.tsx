import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BellRing,
  Cake,
  CalendarDays,
  CalendarHeart,
  CircleDollarSign,
  ClipboardCheck,
  FileCheck2,
  Handshake,
  MessagesSquare,
  KanbanSquare,
  ListChecks,
  Mail,
  MailCheck,
  Truck,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { StatusBadge } from '@/components/data/StatusBadge';
import type { BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState, Skeleton } from '@/components/ui/Feedback';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { Avatar } from '@/components/ui/Avatar';
import { useToast } from '@/context/ToastContext';
import { usePrepareReminderDraft } from '@/features/email/hooks';
import { userMessage } from '@/services';
import { chartAnimate, useChartTheme } from '@/config/chartTheme';
import { cn, formatDate, relativeDay, timeAgo } from '@/lib/utils';
import { formatPeso, formatPesoCompact, formatPesoWhole } from '@/lib/money';
import { daysFromToday } from '@/lib/manila';
import { MODE_LABEL } from '@/lib/premiums';
import type { ActivityType, Activity, EventType, UpcomingEvent } from '@/types';
import type { PremiumStatus } from '@/types/domain';
import type { PipelineStageSummary, PremiumDueRow } from '@/types/dashboard';
import { ChartTooltip } from './ChartParts';

interface BaseProps {
  loading: boolean;
  error?: boolean;
  onRetry?: () => void;
}

function Rows({ n = 4 }: { n?: number }) {
  return (
    <div className="space-y-3" aria-busy="true">
      {Array.from({ length: n }).map((_, i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  );
}

/* ---------------- Upcoming Events ---------------- */
const eventStyle: Record<EventType, { icon: LucideIcon; cls: string }> = {
  Birthday: { icon: Cake, cls: 'bg-gold-50 text-gold-600' },
  'Policy Anniversary': { icon: CalendarHeart, cls: 'bg-gold-50 text-gold-600' },
  Meeting: { icon: Handshake, cls: 'bg-navy-50 text-navy-600' },
  Consultation: { icon: MessagesSquare, cls: 'bg-navy-50 text-navy-600' },
  'Policy Review': { icon: ClipboardCheck, cls: 'bg-teal-50 text-teal-700' },
  Delivery: { icon: Truck, cls: 'bg-teal-50 text-teal-700' },
};

export function UpcomingEvents({ events = [], loading, error, onRetry }: BaseProps & { events?: UpcomingEvent[] }) {
  return (
    <Card className="h-full">
      <CardHeader icon={<CalendarDays className="h-4 w-4" />} title="Upcoming Events" subtitle="Birthdays, anniversaries & appointments · next 14 days" />
      <CardBody className="px-3">
        {error ? (
          <ErrorState inline title="Couldn't load events" onRetry={onRetry} />
        ) : loading ? (
          <Rows />
        ) : events.length === 0 ? (
          <EmptyState title="No upcoming events" description="Use Quick Add to schedule an appointment." />
        ) : (
          <ul>
            {events.map((e) => {
              const { icon: Icon, cls } = eventStyle[e.type];
              return (
                <li key={e.id} className="flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-slate-50">
                  <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', cls)}>
                    <Icon className="h-4 w-4" aria-hidden />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-800">{e.clientName}</p>
                    <p className="truncate text-xs text-slate-500">
                      {e.type} · {e.title}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-semibold text-slate-700">{relativeDay(e.date)}</p>
                    <p className="text-[11px] text-slate-400">{formatDate(e.date, { month: 'short', day: 'numeric' })}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

/* ---------------- Upcoming Premium Payments ---------------- */
const premiumTone: Record<PremiumStatus, { tone: BadgeTone; label: string }> = {
  paid: { tone: 'success', label: 'Paid' },
  pending_verification: { tone: 'info', label: 'Pending verification' },
  partial: { tone: 'warning', label: 'Partial' },
  overdue: { tone: 'danger', label: 'Overdue' },
  not_yet_due: { tone: 'neutral', label: 'Not yet due' },
};

export function UpcomingPremiums({ premiums = [], loading, error, onRetry }: BaseProps & { premiums?: PremiumDueRow[] }) {
  const prepare = usePrepareReminderDraft();
  const toast = useToast();
  const total = premiums.reduce((s, p) => s + p.amountCents, 0);

  return (
    <Card className="h-full">
      <CardHeader
        icon={<CircleDollarSign className="h-4 w-4" />}
        title="Upcoming Premium Payments"
        subtitle={premiums.length ? `${formatPeso(total)} outstanding · due within 14 days or overdue` : 'Nothing due in the next 14 days'}
        action={
          <Link to="/payments">
            <Button size="sm" variant="ghost">
              View all <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        }
      />
      <CardBody className="px-3">
        {error ? (
          <ErrorState inline title="Couldn't load payments" onRetry={onRetry} />
        ) : loading ? (
          <Rows />
        ) : premiums.length === 0 ? (
          <EmptyState icon={<CircleDollarSign className="h-5 w-5" />} title="All caught up" description="No premiums are due or overdue right now." />
        ) : (
          <ul>
            {premiums.map((p) => {
              const d = daysFromToday(p.dueDate);
              const { tone, label } = premiumTone[p.status];
              const drafted = !!p.reminderDraftId;
              return (
                <li key={p.installmentId} className="flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-slate-50">
                  <Avatar name={p.clientName} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-800">{p.clientName}</p>
                    <p className="truncate text-xs text-slate-500">
                      {p.productName} · {MODE_LABEL[p.mode]}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1 text-right">
                    <p className="text-sm font-semibold tabular-nums text-slate-800">{formatPeso(p.amountCents)}</p>
                    <div className="flex items-center gap-1.5">
                      <StatusBadge tone={tone} label={label} />
                      <span className={cn('text-[11px]', d < 0 ? 'font-medium text-red-600' : 'text-slate-400')}>{relativeDay(p.dueDate)}</span>
                    </div>
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={drafted || prepare.isPending}
                    onClick={() =>
                      prepare.mutate(p.installmentId, {
                        onSuccess: () => toast({ kind: 'success', title: 'Reminder draft prepared', description: `${p.clientName} · it will not be sent until you approve it in the Email Center.` }),
                        onError: (e) => toast({ kind: 'error', title: 'Could not prepare the reminder', description: userMessage(e) }),
                      })
                    }
                    aria-label={drafted ? `Reminder draft for ${p.clientName} is awaiting your approval` : `Prepare a reminder draft for ${p.clientName}`}
                    title={drafted ? 'Draft awaiting your approval' : 'Prepare reminder draft (needs your approval to send)'}
                  >
                    {drafted ? <MailCheck className="h-4 w-4 text-navy-600" /> : <BellRing className="h-4 w-4" />}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

/* ---------------- Recent Activities ---------------- */
const activityStyle: Record<ActivityType, { icon: LucideIcon; cls: string }> = {
  client: { icon: UserPlus, cls: 'bg-navy-50 text-navy-600' },
  policy: { icon: FileCheck2, cls: 'bg-emerald-50 text-emerald-600' },
  task: { icon: ListChecks, cls: 'bg-teal-50 text-teal-700' },
  email: { icon: Mail, cls: 'bg-gold-50 text-gold-600' },
  payment: { icon: CircleDollarSign, cls: 'bg-emerald-50 text-emerald-600' },
  pipeline: { icon: KanbanSquare, cls: 'bg-navy-50 text-navy-600' },
};

export function RecentActivities({ activities = [], loading, error, onRetry }: BaseProps & { activities?: Activity[] }) {
  return (
    <Card className="h-full">
      <CardHeader title="Recent Activities" subtitle="Latest actions across your practice" />
      <CardBody>
        {error ? (
          <ErrorState inline title="Couldn't load activity" onRetry={onRetry} />
        ) : loading ? (
          <Rows />
        ) : activities.length === 0 ? (
          <EmptyState title="No activity yet" description="Actions you take will appear here." />
        ) : (
          <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[17px] before:top-2 before:w-px before:bg-line">
            {activities.map((a) => {
              const { icon: Icon, cls } = activityStyle[a.type];
              return (
                <li key={a.id} className="relative flex gap-3">
                  <div className={cn('z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ring-4 ring-surface', cls)}>
                    <Icon className="h-4 w-4" aria-hidden />
                  </div>
                  <div className="min-w-0 pt-0.5">
                    <p className="text-sm text-slate-700">{a.message}</p>
                    <p className="mt-0.5 text-xs text-slate-400">{timeAgo(a.timestamp)}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </CardBody>
    </Card>
  );
}

/* ---------------- Sales Pipeline Overview ---------------- */
// One hue, light → dark as a deal approaches closing (sequential magnitude, not categorical identity).
// The ramp comes from the chart theme (dark: muted → bright; light: light → deep).

export function PipelineOverview({ pipeline = [], loading, error, onRetry }: BaseProps & { pipeline?: PipelineStageSummary[] }) {
  const { chartAxis, labelFill, stageRamp } = useChartTheme();
  const open = pipeline.filter((s) => s.stage !== 'closed_won');
  const openValue = open.reduce((s, d) => s + d.valueCents, 0);
  const openDeals = open.reduce((s, d) => s + d.count, 0);

  return (
    <Card>
      <CardHeader
        title="Sales Pipeline Overview"
        subtitle={loading ? 'Loading…' : `${openDeals} open opportunities · ${formatPesoWhole(openValue)} expected annual premium`}
        action={
          <Link to="/pipeline">
            <Button size="sm" variant="secondary">
              Open pipeline <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        }
      />
      <CardBody>
        {error ? (
          <ErrorState inline title="Couldn't load the pipeline" onRetry={onRetry} />
        ) : loading ? (
          <Skeleton className="h-56 w-full" />
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
            <div className="h-60" role="img" aria-label={`Opportunities by stage: ${pipeline.map((s) => `${s.label} ${s.count}`).join(', ')}`}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={pipeline} layout="vertical" margin={{ top: 0, right: 28, left: 8, bottom: 0 }} barCategoryGap={8}>
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="label" tickLine={false} axisLine={false} tick={chartAxis.tick} width={112} />
                  <Tooltip
                    cursor={{ fill: 'rgba(200,16,46,0.05)' }}
                    content={({ active, payload }) => {
                      const p = payload?.[0]?.payload as PipelineStageSummary | undefined;
                      const color = p ? stageRamp[pipeline.indexOf(p)] : '#000';
                      return <ChartTooltip active={active} label={p?.label} rows={p ? [{ name: 'Opportunities', value: String(p.count), color }, { name: 'Expected premium', value: formatPeso(p.valueCents), color }] : []} />;
                    }}
                  />
                  <Bar isAnimationActive={chartAnimate} dataKey="count" radius={[0, 4, 4, 0]} label={{ position: 'right', fill: labelFill, fontSize: 12, fontWeight: 600 }}>
                    {pipeline.map((d, i) => (
                      <Cell key={d.stage} fill={stageRamp[i]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <ul className="space-y-2 self-center">
              {pipeline.map((d, i) => (
                <li key={d.stage} className="flex items-center gap-2.5 text-sm">
                  <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: stageRamp[i] }} aria-hidden />
                  <span className="flex-1 text-slate-600">{d.label}</span>
                  <span className="font-semibold tabular-nums text-slate-800">{formatPesoCompact(d.valueCents)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
