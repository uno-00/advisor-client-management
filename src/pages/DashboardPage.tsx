import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, ListPlus, RefreshCw, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useUi } from '@/context/UiContext';
import { useDashboardCharts, useDashboardPanels, useDashboardSummary } from '@/features/dashboard/hooks';
import { StatCards } from '@/features/dashboard/components/StatCards';
import { OverdueTasks, TodaysTasks } from '@/features/dashboard/components/TaskPanels';
import { PipelineOverview, RecentActivities, UpcomingEvents, UpcomingPremiums } from '@/features/dashboard/components/InfoPanels';
import { ClientGrowthChart, MonthlySalesChart, PolicyDistributionChart, TaskCompletionChart } from '@/features/dashboard/components/DashboardCharts';
import { queryKeys } from '@/lib/queryKeys';
import { todayManila, formatManilaDate } from '@/lib/manila';

function greeting() {
  // Manila hour, regardless of the browser's timezone.
  const hour = Number(new Intl.DateTimeFormat('en-PH', { hour: 'numeric', hour12: false, timeZone: 'Asia/Manila' }).format(new Date()));
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

export default function DashboardPage() {
  const { user } = useAuth();
  const { openQuickAdd } = useUi();
  const toast = useToast();
  const qc = useQueryClient();

  const summary = useDashboardSummary();
  const panels = useDashboardPanels();
  const charts = useDashboardCharts();
  const refreshing = useIsFetching({ queryKey: queryKeys.dashboard.all }) > 0;

  const onRefresh = async () => {
    await qc.invalidateQueries({ queryKey: queryKeys.dashboard.all });
    toast({ kind: 'success', title: 'Dashboard refreshed' });
  };

  const panelsLoading = panels.isPending;
  const panelsError = panels.isError;
  const chartsLoading = charts.isPending;
  const chartsError = charts.isError;

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm text-slate-500">{formatManilaDate(todayManila(), { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            {greeting()}, {user?.name.split(' ')[0]}
          </h1>
          <p className="mt-1 text-sm text-slate-500">Here's what needs your attention across your practice today.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" leftIcon={<UserPlus className="h-4 w-4" />} onClick={() => openQuickAdd('client')}>
            Add client
          </Button>
          <Button variant="secondary" size="sm" leftIcon={<ListPlus className="h-4 w-4" />} onClick={() => openQuickAdd('task')}>
            Add task
          </Button>
          <Button variant="secondary" size="sm" leftIcon={<CalendarPlus className="h-4 w-4" />} onClick={() => openQuickAdd('event')}>
            Schedule
          </Button>
          <Button variant="ghost" size="icon" onClick={onRefresh} aria-label="Refresh dashboard" title="Refresh">
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      <StatCards summary={summary.data} loading={summary.isPending} error={summary.isError} onRetry={() => void summary.refetch()} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <TodaysTasks tasks={panels.data?.tasksToday} loading={panelsLoading} error={panelsError} onRetry={() => void panels.refetch()} />
        <OverdueTasks tasks={panels.data?.tasksOverdue} loading={panelsLoading} error={panelsError} onRetry={() => void panels.refetch()} />
        <div className="min-w-0 lg:col-span-2 xl:col-span-1">
          <UpcomingEvents events={panels.data?.events} loading={panelsLoading} error={panelsError} onRetry={() => void panels.refetch()} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ClientGrowthChart data={charts.data?.clientGrowth} loading={chartsLoading} error={chartsError} onRetry={() => void charts.refetch()} />
        <MonthlySalesChart data={charts.data?.monthlySales} loading={chartsLoading} error={chartsError} onRetry={() => void charts.refetch()} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <PolicyDistributionChart data={charts.data?.policyDistribution} loading={chartsLoading} error={chartsError} onRetry={() => void charts.refetch()} />
        <div className="min-w-0 lg:col-span-2">
          <TaskCompletionChart data={charts.data?.taskCompletion} loading={chartsLoading} error={chartsError} onRetry={() => void charts.refetch()} />
        </div>
      </div>

      <PipelineOverview pipeline={panels.data?.pipeline} loading={panelsLoading} error={panelsError} onRetry={() => void panels.refetch()} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <div className="min-w-0 lg:col-span-3">
          <UpcomingPremiums premiums={panels.data?.premiums} loading={panelsLoading} error={panelsError} onRetry={() => void panels.refetch()} />
        </div>
        <div className="min-w-0 lg:col-span-2">
          <RecentActivities activities={panels.data?.activities} loading={panelsLoading} error={panelsError} onRetry={() => void panels.refetch()} />
        </div>
      </div>
    </div>
  );
}
