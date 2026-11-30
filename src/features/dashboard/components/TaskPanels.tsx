import { useState } from 'react';
import { AlertCircle, CalendarClock, Check, CheckCircle2, ListChecks, Trash2 } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState, Skeleton } from '@/components/ui/Feedback';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { useToast } from '@/context/ToastContext';
import { useCompleteTask, useDeleteTask, useReopenTask, useRescheduleTask } from '@/features/tasks/hooks';
import { userMessage } from '@/services';
import { cn, dayOffset, formatTime, relativeDay } from '@/lib/utils';
import type { Task, TaskPriority } from '@/types';

const priorityTone: Record<TaskPriority, 'danger' | 'warning' | 'neutral'> = { High: 'danger', Medium: 'warning', Low: 'neutral' };

function ListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  );
}

function TaskRow({ task, overdue }: { task: Task; overdue?: boolean }) {
  const complete = useCompleteTask();
  const reopen = useReopenTask();
  const reschedule = useRescheduleTask();
  const remove = useDeleteTask();
  const toast = useToast();
  const done = task.status === 'Completed';
  const busy = complete.isPending || reopen.isPending || reschedule.isPending || remove.isPending;

  const fail = (e: unknown) => toast({ kind: 'error', title: 'Could not update the task', description: userMessage(e) });

  return (
    <li className={cn('group flex items-start gap-3 rounded-xl px-2 py-2.5 hover:bg-slate-50', busy && 'opacity-60')}>
      <button
        disabled={busy}
        onClick={() =>
          done
            ? reopen.mutate(task.id, { onError: fail })
            : complete.mutate(task.id, { onSuccess: () => toast({ kind: 'success', title: 'Task completed', description: task.title }), onError: fail })
        }
        role="checkbox"
        aria-checked={done}
        aria-label={`Mark "${task.title}" ${done ? 'pending' : 'complete'}`}
        className={cn(
          'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors cursor-pointer',
          done ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-300 bg-surface hover:border-navy-500',
        )}
      >
        {done && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
      </button>
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm font-medium text-slate-800', done && 'text-slate-400 line-through')}>{task.title}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
          {task.clientName && <span>{task.clientName}</span>}
          {task.dueTime && <span>· {formatTime(task.dueTime)}</span>}
          {overdue && <span className="font-medium text-red-600">· {relativeDay(task.dueDate)}</span>}
          <Badge tone={priorityTone[task.priority]}>{task.priority}</Badge>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-0.5 opacity-100 transition-opacity focus-within:opacity-100 group-hover:opacity-100 sm:opacity-0">
        {overdue && !done && (
          <button
            disabled={busy}
            onClick={() => reschedule.mutate({ id: task.id, dueDate: dayOffset(1) }, { onSuccess: () => toast({ kind: 'info', title: 'Rescheduled to tomorrow', description: task.title }), onError: fail })}
            className="rounded-md p-1.5 text-slate-400 hover:bg-surface hover:text-navy-600 cursor-pointer"
            aria-label={`Reschedule "${task.title}" to tomorrow`}
            title="Reschedule to tomorrow"
          >
            <CalendarClock className="h-4 w-4" />
          </button>
        )}
        <button
          disabled={busy}
          onClick={() => remove.mutate(task.id, { onSuccess: () => toast({ kind: 'info', title: 'Task deleted', description: task.title }), onError: fail })}
          className="rounded-md p-1.5 text-slate-400 hover:bg-surface hover:text-red-600 cursor-pointer"
          aria-label={`Delete "${task.title}"`}
          title="Delete task"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </li>
  );
}

interface PanelProps {
  tasks?: Task[];
  loading: boolean;
  error?: boolean;
  onRetry?: () => void;
}

export function TodaysTasks({ tasks = [], loading, error, onRetry }: PanelProps) {
  const [showDone, setShowDone] = useState(true);
  const doneCount = tasks.filter((t) => t.status === 'Completed').length;
  const visible = showDone ? tasks : tasks.filter((t) => t.status === 'Pending');

  return (
    <Card className="h-full">
      <CardHeader
        icon={<ListChecks className="h-4 w-4" />}
        title="Today's Tasks"
        subtitle={tasks.length ? `${doneCount} of ${tasks.length} done` : 'Nothing scheduled'}
        action={
          <Button size="sm" variant="ghost" onClick={() => setShowDone((s) => !s)}>
            {showDone ? 'Hide done' : 'Show done'}
          </Button>
        }
      />
      <CardBody className="px-3">
        {error ? (
          <ErrorState inline title="Couldn't load tasks" onRetry={onRetry} />
        ) : loading ? (
          <ListSkeleton />
        ) : visible.length === 0 ? (
          <EmptyState icon={<CheckCircle2 className="h-5 w-5" />} title="You're all clear" description="No tasks left for today." />
        ) : (
          <ul>{visible.map((t) => <TaskRow key={t.id} task={t} />)}</ul>
        )}
      </CardBody>
    </Card>
  );
}

export function OverdueTasks({ tasks = [], loading, error, onRetry }: PanelProps) {
  return (
    <Card className="h-full">
      <CardHeader
        icon={<AlertCircle className="h-4 w-4 text-red-600" />}
        title="Overdue Tasks"
        subtitle={tasks.length ? `${tasks.length} need attention` : 'No overdue tasks'}
        action={tasks.length > 0 ? <Badge tone="danger">{tasks.length}</Badge> : undefined}
      />
      <CardBody className="px-3">
        {error ? (
          <ErrorState inline title="Couldn't load tasks" onRetry={onRetry} />
        ) : loading ? (
          <ListSkeleton />
        ) : tasks.length === 0 ? (
          <EmptyState icon={<CheckCircle2 className="h-5 w-5" />} title="Nothing overdue" description="Great job staying on top of follow-ups." />
        ) : (
          <ul>{tasks.map((t) => <TaskRow key={t.id} task={t} overdue />)}</ul>
        )}
      </CardBody>
    </Card>
  );
}
