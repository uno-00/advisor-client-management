import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarPlus, CheckCircle2, ClipboardCheck, RotateCcw, SkipForward } from 'lucide-react';
import { DataTable, type Column } from '@/components/data/DataTable';
import { FilterBar } from '@/components/data/FilterBar';
import { StatusBadge } from '@/components/data/StatusBadge';
import { EmptyState } from '@/components/ui/Feedback';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { QuickFormModal, type QuickField } from '@/components/feedback/QuickFormModal';
import { PageHeader, SegmentTabs, StatRow, StatTile } from '@/components/layout/PageParts';
import { useToast } from '@/context/ToastContext';
import { useCompleteReview, useReopenReview, useReviews, useScheduleReview, useSkipReview } from '@/features/modules/hooks';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { userMessage } from '@/services';
import { dayOffset } from '@/lib/manila';
import { formatDate, relativeDay } from '@/lib/utils';
import type { ReviewRow, ReviewStatus } from '@/types/modules';

type Tab = ReviewStatus | 'all' | 'overdue';
type Action = { kind: 'schedule' | 'complete' | 'skip'; row: ReviewRow };

const DEFAULTS = { tab: 'to_schedule', q: '' };
const STATUS_LABEL: Record<ReviewStatus, string> = { to_schedule: 'To schedule', scheduled: 'Scheduled', completed: 'Completed', skipped: 'Skipped' };
const STATUS_TONE: Record<ReviewStatus, 'warning' | 'navy' | 'success' | 'neutral'> = { to_schedule: 'warning', scheduled: 'navy', completed: 'success', skipped: 'neutral' };
const OUTCOMES = ['Coverage adequate', 'Increase coverage discussed', 'Added a rider request', 'Beneficiary updated', 'Client to think it over'];

export default function PolicyReviewPage() {
  const toast = useToast();
  const { filters, setFilters, reset } = useUrlFilters(DEFAULTS);
  const tab = filters.tab as Tab;
  const { data = [], isPending, isError, refetch } = useReviews({ status: tab, q: filters.q });
  const { data: all = [] } = useReviews({ status: 'all' });
  const schedule = useScheduleReview();
  const complete = useCompleteReview();
  const skip = useSkipReview();
  const reopen = useReopenReview();
  const [action, setAction] = useState<Action | null>(null);

  const counts = useMemo(() => ({
    to_schedule: all.filter((r) => r.status === 'to_schedule').length,
    scheduled: all.filter((r) => r.status === 'scheduled').length,
    overdue: all.filter((r) => r.overdue).length,
    completed: all.filter((r) => r.status === 'completed').length,
  }), [all]);

  const done = (title: string) => () => toast({ kind: 'success', title });
  const fail = (title: string) => (e: unknown) => toast({ kind: 'error', title, description: userMessage(e) });

  const columns: Column<ReviewRow>[] = [
    {
      key: 'client',
      header: 'Client & policy',
      cell: (r) => (
        <div className="min-w-0">
          <Link to={`/clients/${r.clientId}`} className="font-medium text-slate-900 hover:underline" onClick={(e) => e.stopPropagation()}>{r.clientName}</Link>
          <p className="truncate text-xs text-slate-500"><Link to={`/policies/${r.policyId}`} className="hover:underline" onClick={(e) => e.stopPropagation()}>{r.policyNumber}</Link> · {r.productName}</p>
        </div>
      ),
    },
    { key: 'due', header: 'Due', cell: (r) => <div className="text-sm"><p>{formatDate(r.dueDate)}</p><p className="text-xs text-slate-500">{r.status === 'completed' || r.status === 'skipped' ? '' : relativeDay(r.dueDate)}</p></div> },
    {
      key: 'when',
      header: 'Meeting',
      hideBelowMd: true,
      cell: (r) => (r.status === 'completed' ? <span className="text-xs text-slate-600">Done {r.completedDate ? formatDate(r.completedDate) : ''}</span> : r.scheduledDate ? <span className="text-xs text-slate-700">{formatDate(r.scheduledDate, { weekday: 'short', month: 'short', day: 'numeric' })}</span> : <span className="text-xs text-slate-400">Not scheduled</span>),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge tone={STATUS_TONE[r.status]} label={STATUS_LABEL[r.status]} />
          {r.overdue && <StatusBadge tone="danger" label="Overdue" />}
        </div>
      ),
    },
    { key: 'outcome', header: 'Outcome', hideBelowMd: true, cell: (r) => <span className="text-xs text-slate-600">{r.outcome ?? (r.status === 'skipped' ? r.notes : '') ?? ''}</span> },
  ];

  const menuFor = (r: ReviewRow): MenuItem[] =>
    r.status === 'completed' || r.status === 'skipped'
      ? [{ label: 'Reopen', icon: <RotateCcw className="h-4 w-4" />, onSelect: () => reopen.mutate(r.id, { onSuccess: done('Review reopened'), onError: fail('Could not reopen') }) }]
      : [
          { label: r.scheduledDate ? 'Reschedule' : 'Schedule', icon: <CalendarPlus className="h-4 w-4" />, onSelect: () => setAction({ kind: 'schedule', row: r }) },
          { label: 'Mark completed', icon: <CheckCircle2 className="h-4 w-4" />, onSelect: () => setAction({ kind: 'complete', row: r }) },
          { label: 'Skip this review', icon: <SkipForward className="h-4 w-4" />, onSelect: () => setAction({ kind: 'skip', row: r }) },
        ];

  const modal: { title: string; fields: QuickField[]; submit: string; run: (v: Record<string, string>) => Promise<unknown> } | null = action
    ? action.kind === 'schedule'
      ? { title: 'Schedule review', submit: 'Schedule', fields: [{ name: 'date', label: 'Meeting date', type: 'date', required: true, min: dayOffset(0), initial: action.row.scheduledDate ?? dayOffset(3) }], run: (v) => schedule.mutateAsync({ id: action.row.id, date: v.date }).then(done('Review scheduled')) }
      : action.kind === 'complete'
        ? { title: 'Complete review', submit: 'Mark completed', fields: [{ name: 'outcome', label: 'Outcome', type: 'select', options: OUTCOMES.map((o) => ({ value: o, label: o })) }, { name: 'notes', label: 'Notes', type: 'textarea', maxLength: 1000, hint: 'Optional — what was discussed and agreed' }], run: (v) => complete.mutateAsync({ id: action.row.id, outcome: v.outcome, notes: v.notes }).then(done('Review completed')) }
        : { title: 'Skip review', submit: 'Skip', fields: [{ name: 'reason', label: 'Reason', type: 'text', required: true, minLength: 5, maxLength: 200 }], run: (v) => skip.mutateAsync({ id: action.row.id, reason: v.reason }).then(done('Review skipped')) }
    : null;

  return (
    <div className="mx-auto max-w-[1300px] space-y-5">
      <PageHeader title="Policy Review" subtitle="Annual coverage reviews, timed to each policy's anniversary." />
      <StatRow>
        <StatTile label="To schedule" value={counts.to_schedule} tone={counts.to_schedule ? 'warning' : 'neutral'} />
        <StatTile label="Scheduled" value={counts.scheduled} />
        <StatTile label="Overdue" value={counts.overdue} tone={counts.overdue ? 'danger' : 'neutral'} />
        <StatTile label="Completed" value={counts.completed} tone="success" />
      </StatRow>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <SegmentTabs<Tab>
          label="Review status"
          value={tab}
          onChange={(t) => setFilters({ tab: t })}
          items={[{ key: 'to_schedule', label: 'To schedule' }, { key: 'scheduled', label: 'Scheduled' }, { key: 'overdue', label: 'Overdue' }, { key: 'completed', label: 'Completed' }, { key: 'all', label: 'All' }]}
        />
        <div className="flex-1"><FilterBar search={filters.q} onSearchChange={(q) => setFilters({ q })} searchPlaceholder="Search client or policy" onClear={reset} /></div>
      </div>

      {isError ? (
        <ErrorState inline title="Couldn't load reviews" onRetry={() => void refetch()} />
      ) : (
        <DataTable
          caption="Policy reviews"
          columns={columns}
          data={data}
          rowKey={(r) => r.id}
          loading={isPending}
          empty={<EmptyState icon={<ClipboardCheck className="h-5 w-5" />} title="No reviews here" description="Try another tab." />}
          mobileCard={(r) => (
            <div>
              <div className="flex items-center justify-between gap-2"><p className="font-medium text-slate-900">{r.clientName}</p><StatusBadge tone={STATUS_TONE[r.status]} label={STATUS_LABEL[r.status]} /></div>
              <p className="mt-1 text-xs text-slate-500">{r.policyNumber} · due {formatDate(r.dueDate)}{r.overdue ? ' · overdue' : ''}</p>
              <div className="mt-2"><Menu label={`Actions for ${r.clientName}`} items={menuFor(r)} align="left" /></div>
            </div>
          )}
          rowActions={(r) => <Menu label={`Actions for ${r.clientName} review`} items={menuFor(r)} />}
        />
      )}

      {modal && action && (
        <QuickFormModal open onClose={() => setAction(null)} title={modal.title} description={`${action.row.clientName} · ${action.row.policyNumber}`} fields={modal.fields} submitLabel={modal.submit} onSubmit={modal.run} />
      )}
    </div>
  );
}
