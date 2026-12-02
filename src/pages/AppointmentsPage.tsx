// Appointments/Meetings/Consultation (was Policy Review): every appointment with a client — meetings, consultations
// and policy reviews — and what happened: Done, Reschedule, Cancelled or No Show. The same records show in Tasks and
// the Calendar.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, CalendarDays, Eye, Plus, Trash2 } from 'lucide-react';
import { DataTable, type Column } from '@/components/data/DataTable';
import { FilterBar } from '@/components/data/FilterBar';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/FormField';
import { EmptyState } from '@/components/ui/Feedback';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { QuickFormModal } from '@/components/feedback/QuickFormModal';
import { PageHeader, SegmentTabs, StatRow, StatTile } from '@/components/layout/PageParts';
import { useToast } from '@/context/ToastContext';
import { useUi } from '@/context/UiContext';
import { AppointmentDialog, time12 } from '@/features/appointments/AppointmentDialog';
import { APPOINTMENT_STATUS_LABEL, APPOINTMENT_STATUS_TONE, APPOINTMENT_TYPES, isClosedAppointment } from '@/features/appointments/constants';
import { useAppointments, useCrmMutation, useSetAppointmentStatus } from '@/features/modules/hooks';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { api, userMessage } from '@/services';
import { dayOffset, todayManila } from '@/lib/manila';
import { formatDate, relativeDay } from '@/lib/utils';
import type { Appointment, AppointmentStatus } from '@/types/domain';

type Tab = 'upcoming' | 'needs_update' | 'done' | 'cancelled' | 'no_show' | 'all';
const DEFAULTS = { tab: 'upcoming', q: '', type: 'all' };
const STATUSES: AppointmentStatus[] = ['scheduled', 'done', 'rescheduled', 'cancelled', 'no_show'];

const statusOf = (a: Appointment): AppointmentStatus => a.status ?? (a.completed ? 'done' : 'scheduled');

export default function AppointmentsPage() {
  const toast = useToast();
  const { openQuickAdd } = useUi();
  const { filters, setFilters, reset } = useUrlFilters(DEFAULTS);
  const tab = filters.tab as Tab;
  const { data: all = [], isPending, isError, refetch } = useAppointments(filters.q || undefined);
  const setStatus = useSetAppointmentStatus();
  const remove = useCrmMutation((id: string) => api.appointments.remove(id));
  const [rescheduling, setRescheduling] = useState<Appointment | null>(null);
  const [opened, setOpened] = useState<Appointment | null>(null);
  const [deleting, setDeleting] = useState<Appointment | null>(null);
  const today = todayManila();

  const typed = useMemo(() => all.filter((a) => filters.type === 'all' || a.type === filters.type), [all, filters.type]);
  const groups = useMemo(() => {
    const open = typed.filter((a) => !isClosedAppointment(statusOf(a)));
    return {
      upcoming: open.filter((a) => a.date >= today),
      // Its date has passed and nothing was recorded yet: done, rescheduled, cancelled or a no-show?
      needs_update: open.filter((a) => a.date < today),
      done: typed.filter((a) => statusOf(a) === 'done').reverse(),
      cancelled: typed.filter((a) => statusOf(a) === 'cancelled').reverse(),
      no_show: typed.filter((a) => statusOf(a) === 'no_show').reverse(),
      all: [...typed].reverse(),
    };
  }, [typed, today]);
  const rows = groups[tab] ?? groups.upcoming;

  const change = (a: Appointment, status: AppointmentStatus) => {
    if (status === 'rescheduled') return setRescheduling(a);
    setStatus.mutate(
      { id: a.id, status },
      {
        onSuccess: () => toast({ kind: status === 'done' ? 'success' : 'info', title: `${APPOINTMENT_STATUS_LABEL[status]}`, description: a.title }),
        onError: (e) => toast({ kind: 'error', title: 'Could not update the appointment', description: userMessage(e) }),
      },
    );
  };

  const statusSelect = (a: Appointment) => {
    const current = statusOf(a);
    return (
      <Select
        aria-label={`Status of ${a.title}`}
        value={current}
        disabled={setStatus.isPending}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => change(a, e.target.value as AppointmentStatus)}
        className="h-8 w-auto min-w-[9.5rem] py-0 text-xs"
      >
        {STATUSES.map((s) => (
          <option key={s} value={s}>{s === 'rescheduled' && current !== 'rescheduled' ? 'Reschedule…' : APPOINTMENT_STATUS_LABEL[s]}</option>
        ))}
      </Select>
    );
  };

  const menuFor = (a: Appointment): MenuItem[] => [
    { label: 'Open details', icon: <Eye className="h-4 w-4" />, onSelect: () => setOpened(a) },
    { label: 'Reschedule', icon: <CalendarClock className="h-4 w-4" />, onSelect: () => setRescheduling(a) },
    { label: 'Delete', icon: <Trash2 className="h-4 w-4" />, danger: true, onSelect: () => setDeleting(a) },
  ];

  const columns: Column<Appointment>[] = [
    {
      key: 'when',
      header: 'When',
      cell: (a) => (
        <div className="text-sm">
          <p className="text-slate-900">{formatDate(a.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</p>
          <p className="text-xs text-slate-500">{[a.time ? time12(a.time) : null, !isClosedAppointment(statusOf(a)) ? relativeDay(a.date) : null].filter(Boolean).join(' · ')}</p>
        </div>
      ),
    },
    {
      key: 'what',
      header: 'Appointment',
      cell: (a) => (
        <div className="min-w-0">
          <button type="button" className="text-left font-medium text-slate-900 hover:underline cursor-pointer" onClick={() => setOpened(a)}>{a.title}</button>
          <p className="truncate text-xs text-slate-500">
            {a.type} · {a.clientId ? <Link to={`/clients/${a.clientId}`} className="hover:underline">{a.clientName}</Link> : a.clientName}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (a) => (
        <div className="flex flex-wrap items-center gap-1.5">
          {statusSelect(a)}
          {!isClosedAppointment(statusOf(a)) && a.date < today && <StatusBadge tone="warning" label="Update needed" />}
        </div>
      ),
    },
    { key: 'notes', header: 'Notes', hideBelowMd: true, cell: (a) => <span className="line-clamp-2 text-xs text-slate-600">{a.detail ?? ''}</span> },
  ];

  return (
    <div className="mx-auto max-w-[1300px] space-y-5">
      <PageHeader
        title="Appointments/Meetings/Consultation"
        subtitle="Meetings, consultations and policy reviews with your clients, and what happened at each one."
        actions={<Button variant="gold" leftIcon={<Plus className="h-4 w-4" />} onClick={() => openQuickAdd('event')}>Add appointment</Button>}
      />
      <StatRow>
        <StatTile label="Upcoming" value={groups.upcoming.length} />
        <StatTile label="Update needed" value={groups.needs_update.length} tone={groups.needs_update.length ? 'warning' : 'neutral'} hint="Date passed, no status yet" />
        <StatTile label="Done" value={groups.done.length} tone="success" />
        <StatTile label="Cancelled / No Show" value={groups.cancelled.length + groups.no_show.length} />
      </StatRow>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <SegmentTabs<Tab>
          label="Appointment status"
          value={tab}
          onChange={(t) => setFilters({ tab: t })}
          items={[
            { key: 'upcoming', label: 'Upcoming', count: groups.upcoming.length },
            { key: 'needs_update', label: 'Update needed', count: groups.needs_update.length },
            { key: 'done', label: 'Done' },
            { key: 'cancelled', label: 'Cancelled' },
            { key: 'no_show', label: 'No Show' },
            { key: 'all', label: 'All' },
          ]}
        />
        <div className="flex-1">
          <FilterBar search={filters.q} onSearchChange={(q) => setFilters({ q })} searchPlaceholder="Search title, client or notes" activeCount={filters.type !== 'all' ? 1 : 0} onClear={reset}>
            <Select aria-label="Type" value={filters.type} onChange={(e) => setFilters({ type: e.target.value })} className="w-44">
              <option value="all">All types</option>
              {APPOINTMENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </Select>
          </FilterBar>
        </div>
      </div>

      {isError ? (
        <ErrorState inline title="Couldn't load appointments" onRetry={() => void refetch()} />
      ) : (
        <DataTable
          caption="Appointments, meetings and consultations"
          columns={columns}
          data={rows}
          rowKey={(a) => a.id}
          loading={isPending}
          empty={<EmptyState icon={<CalendarDays className="h-5 w-5" />} title="No appointments here" description="Try another tab, or add one." action={<Button size="sm" onClick={() => openQuickAdd('event')}>Add appointment</Button>} />}
          mobileCard={(a) => (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <button type="button" className="text-left font-medium text-slate-900 cursor-pointer" onClick={() => setOpened(a)}>{a.title}</button>
                <StatusBadge tone={APPOINTMENT_STATUS_TONE[statusOf(a)]} label={APPOINTMENT_STATUS_LABEL[statusOf(a)]} />
              </div>
              <p className="text-xs text-slate-500">{a.type} · {a.clientName} · {formatDate(a.date)}{a.time ? ` · ${time12(a.time)}` : ''}</p>
              <div className="flex items-center gap-2">{statusSelect(a)}<Menu label={`Actions for ${a.title}`} items={menuFor(a)} align="left" /></div>
            </div>
          )}
          rowActions={(a) => <Menu label={`Actions for ${a.title}`} items={menuFor(a)} />}
        />
      )}

      {rescheduling && (
        <QuickFormModal
          open
          onClose={() => setRescheduling(null)}
          title="Reschedule"
          description={`${rescheduling.title} · ${rescheduling.clientName}`}
          submitLabel="Reschedule"
          fields={[
            { name: 'date', label: 'New date', type: 'date', required: true, min: dayOffset(0), initial: rescheduling.date >= today ? rescheduling.date : dayOffset(1) },
            { name: 'time', label: 'Time', type: 'time', hint: 'Optional', initial: rescheduling.time ?? '' },
          ]}
          onSubmit={(v) => setStatus.mutateAsync({ id: rescheduling.id, status: 'rescheduled', date: v.date, time: v.time || undefined }).then(() => toast({ kind: 'success', title: 'Rescheduled', description: `${rescheduling.title} · ${formatDate(v.date)}` }))}
        />
      )}
      {opened && <AppointmentDialog appt={{ ...opened, notes: opened.detail }} onClose={() => setOpened(null)} />}
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete this appointment?"
        tone="danger"
        confirmLabel="Delete"
        loading={remove.isPending}
        consequences={[deleting ? `${deleting.title} — ${formatDate(deleting.date)}` : '', 'It is removed from Tasks, the Calendar and the Dashboard.']}
        onConfirm={() =>
          remove.mutate(deleting!.id, {
            onSuccess: () => { setDeleting(null); toast({ kind: 'info', title: 'Appointment deleted' }); },
            onError: (e) => toast({ kind: 'error', title: 'Could not delete the appointment', description: userMessage(e) }),
          })
        }
      />
    </div>
  );
}
