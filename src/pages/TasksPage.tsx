import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { CalendarDays, CalendarPlus, ListChecks, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { FilterBar } from '@/components/data/FilterBar';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { Select } from '@/components/ui/FormField';
import { EmptyState, Skeleton } from '@/components/ui/Feedback';
import { Menu } from '@/components/ui/Menu';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { QuickFormModal } from '@/components/feedback/QuickFormModal';
import { PageHeader, SegmentTabs, StatRow, StatTile } from '@/components/layout/PageParts';
import { useToast } from '@/context/ToastContext';
import { useUi } from '@/context/UiContext';
import { useCompleteTaskM, useRemoveTaskM, useReopenTaskM, useRescheduleTaskM, useTaskList } from '@/features/modules/hooks';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { userMessage } from '@/services';
import { dayOffset, todayManila } from '@/lib/manila';
import { cn, formatDate, relativeDay } from '@/lib/utils';
import type { Task, TaskCategory, TaskPriority } from '@/types';

type Tab = 'today' | 'overdue' | 'upcoming' | 'completed' | 'all';
const DEFAULTS = { tab: 'today', q: '', category: 'all', priority: 'all', view: '' };
const CATEGORIES: TaskCategory[] = ['Follow-up', 'Policy Review', 'Delivery', 'After Sales', 'Meeting', 'Admin'];
const PRIORITY_TONE: Record<TaskPriority, 'danger' | 'warning' | 'neutral'> = { High: 'danger', Medium: 'warning', Low: 'neutral' };

export default function TasksPage() {
  const toast = useToast();
  const { openQuickAdd } = useUi();
  const { filters, setFilters, reset, activeCount } = useUrlFilters(DEFAULTS);
  const tab = filters.tab as Tab;
  const { data: all = [], isPending, isError, refetch } = useTaskList({ status: 'all', q: filters.q, category: filters.category as TaskCategory | 'all', priority: filters.priority as TaskPriority | 'all' });
  const complete = useCompleteTaskM();
  const reopen = useReopenTaskM();
  const reschedule = useRescheduleTaskM();
  const remove = useRemoveTaskM();
  const [moving, setMoving] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState<Task | null>(null);
  const today = todayManila();

  const pending = all.filter((t) => t.status === 'Pending');
  const groups: Record<Tab, Task[]> = {
    today: pending.filter((t) => t.dueDate === today),
    overdue: pending.filter((t) => t.dueDate < today),
    upcoming: pending.filter((t) => t.dueDate > today),
    completed: all.filter((t) => t.status === 'Completed').sort((a, b) => b.dueDate.localeCompare(a.dueDate)),
    all,
  };
  const rows = groups[tab];

  const toggle = (t: Task) =>
    (t.status === 'Pending' ? complete : reopen).mutate(t.id, {
      onSuccess: () => toast({ kind: t.status === 'Pending' ? 'success' : 'info', title: t.status === 'Pending' ? 'Task completed' : 'Task reopened', description: t.title }),
      onError: (e) => toast({ kind: 'error', title: 'Could not update the task', description: userMessage(e) }),
    });

  // The calendar moved to its own page (with everything that has a date); old links still land there.
  if (filters.view === 'calendar') return <Navigate to="/calendar" replace />;

  return (
    <div className="mx-auto max-w-[1200px] space-y-5">
      <PageHeader
        title="Tasks & Follow-ups"
        subtitle="Everything you need to do, linked to your clients."
        actions={
          <>
            <Link to="/calendar" className="inline-flex h-10 items-center gap-2 rounded-lg border border-line bg-slate-50 px-4 text-sm font-medium text-slate-800 hover:border-slate-300 hover:bg-slate-100">
              <CalendarDays className="h-4 w-4" /> Calendar
            </Link>
            <Button variant="gold" leftIcon={<Plus className="h-4 w-4" />} onClick={() => openQuickAdd('task')}>Add task</Button>
          </>
        }
      />
      <StatRow>
        <StatTile label="Due today" value={groups.today.length} />
        <StatTile label="Overdue" value={groups.overdue.length} tone={groups.overdue.length ? 'danger' : 'neutral'} />
        <StatTile label="Upcoming" value={groups.upcoming.length} />
        <StatTile label="Completed" value={groups.completed.length} tone="success" />
      </StatRow>

      <FilterBar search={filters.q} onSearchChange={(q) => setFilters({ q })} searchPlaceholder="Search tasks or clients" activeCount={activeCount - (filters.tab !== 'today' ? 1 : 0)} onClear={reset}>
        <Select aria-label="Category" className="w-auto min-w-40" value={filters.category} onChange={(e) => setFilters({ category: e.target.value })}>
          <option value="all">All categories</option>
          {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </Select>
        <Select aria-label="Priority" className="w-auto min-w-36" value={filters.priority} onChange={(e) => setFilters({ priority: e.target.value })}>
          <option value="all">Any priority</option>
          {(['High', 'Medium', 'Low'] as const).map((p) => <option key={p}>{p}</option>)}
        </Select>
      </FilterBar>

      {isError ? (
        <ErrorState inline title="Couldn't load tasks" onRetry={() => void refetch()} />
      ) : isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          <SegmentTabs<Tab> label="Task list" value={tab} onChange={(t) => setFilters({ tab: t })} items={[{ key: 'today', label: 'Today', count: groups.today.length }, { key: 'overdue', label: 'Overdue', count: groups.overdue.length }, { key: 'upcoming', label: 'Upcoming', count: groups.upcoming.length }, { key: 'completed', label: 'Completed', count: groups.completed.length }, { key: 'all', label: 'All' }]} />
          <Card>
            {rows.length === 0 ? (
              <div className="py-6"><EmptyState icon={<ListChecks className="h-5 w-5" />} title={tab === 'overdue' ? 'Nothing overdue' : 'No tasks here'} action={<Button size="sm" onClick={() => openQuickAdd('task')}>Add task</Button>} /></div>
            ) : (
              <ul className="divide-y divide-line" aria-label="Tasks">
                {rows.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 px-4 py-3">
                    <Checkbox aria-label={t.status === 'Pending' ? `Complete ${t.title}` : `Reopen ${t.title}`} checked={t.status === 'Completed'} onChange={() => toggle(t)} />
                    <div className="min-w-0 flex-1">
                      <p className={cn('text-sm font-medium', t.status === 'Completed' ? 'text-slate-400 line-through' : 'text-slate-900')}>{t.title}</p>
                      <p className="text-xs text-slate-500">
                        {t.clientId ? <Link to={`/clients/${t.clientId}`} className="hover:underline">{t.clientName}</Link> : t.clientName ?? 'No client'} · {t.category}
                      </p>
                    </div>
                    <StatusBadge tone={PRIORITY_TONE[t.priority]} label={t.priority} />
                    <span className={cn('w-28 shrink-0 text-right text-xs', t.status === 'Pending' && t.dueDate < today ? 'font-medium text-red-600' : 'text-slate-500')}>
                      {relativeDay(t.dueDate)}{t.dueTime ? ` · ${t.dueTime}` : ''}
                    </span>
                    <Menu
                      label={`Actions for ${t.title}`}
                      items={[
                        ...(t.status === 'Pending' ? [{ label: 'Reschedule', icon: <CalendarPlus className="h-4 w-4" />, onSelect: () => setMoving(t) }] : [{ label: 'Reopen', icon: <RotateCcw className="h-4 w-4" />, onSelect: () => toggle(t) }]),
                        { label: 'Delete', icon: <Trash2 className="h-4 w-4" />, danger: true, onSelect: () => setDeleting(t) },
                      ]}
                    />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}

      {moving && (
        <QuickFormModal open onClose={() => setMoving(null)} title="Reschedule task" description={moving.title} submitLabel="Reschedule" fields={[{ name: 'dueDate', label: 'New due date', type: 'date', required: true, min: dayOffset(0), initial: moving.dueDate < today ? today : moving.dueDate }]} onSubmit={(v) => reschedule.mutateAsync({ id: moving.id, dueDate: v.dueDate }).then(() => toast({ kind: 'success', title: 'Task rescheduled', description: formatDate(v.dueDate) }))} />
      )}
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} title="Delete this task?" tone="danger" confirmLabel="Delete" loading={remove.isPending} consequences={['The task is removed permanently.']} onConfirm={() => remove.mutate(deleting!.id, { onSuccess: () => { setDeleting(null); toast({ kind: 'info', title: 'Task deleted' }); } })} />
    </div>
  );
}
