// Calendar: everything with a date in one month view — appointments, tasks, premiums due, birthdays, policy
// anniversaries, policy reviews, deliveries and after-sales follow-ups. Pick a day to see its list and open each item;
// add an appointment or a task on that day. Filters hide kinds. The month, day and filters live in the URL.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Award, Cake, CalendarClock, CalendarPlus, ChevronLeft, ChevronRight, ClipboardCheck, HeartHandshake, ListChecks, ListPlus, Trash2, Truck, UserRound, Wallet, type LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState, Skeleton } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { PageHeader } from '@/components/layout/PageParts';
import { useToast } from '@/context/ToastContext';
import { useUi } from '@/context/UiContext';
import { useCrmMutation } from '@/features/modules/hooks';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { addDays, addMonths, daysFromToday, startOfMonth, todayManila } from '@/lib/manila';
import { cn } from '@/lib/utils';
import { api, userMessage } from '@/services';
import type { CalendarEvent, CalendarKind } from '@/types/modules';

export const KINDS: { kind: CalendarKind; label: string; icon: LucideIcon; dot: string; tint: string }[] = [
  { kind: 'appointment', label: 'Appointments', icon: CalendarClock, dot: 'bg-navy-500', tint: 'text-navy-600 bg-navy-500/10' },
  { kind: 'task', label: 'Tasks', icon: ListChecks, dot: 'bg-slate-500', tint: 'text-slate-600 bg-slate-500/10' },
  { kind: 'premium', label: 'Premiums due', icon: Wallet, dot: 'bg-amber-500', tint: 'text-amber-700 bg-amber-500/10' },
  { kind: 'birthday', label: 'Birthdays', icon: Cake, dot: 'bg-pink-500', tint: 'text-pink-600 bg-pink-500/10' },
  { kind: 'anniversary', label: 'Anniversaries', icon: Award, dot: 'bg-violet-500', tint: 'text-violet-600 bg-violet-500/10' },
  { kind: 'review', label: 'Policy reviews', icon: ClipboardCheck, dot: 'bg-sky-500', tint: 'text-sky-600 bg-sky-500/10' },
  { kind: 'delivery', label: 'Deliveries', icon: Truck, dot: 'bg-emerald-500', tint: 'text-emerald-600 bg-emerald-500/10' },
  { kind: 'after_sales', label: 'After sales', icon: HeartHandshake, dot: 'bg-teal-500', tint: 'text-teal-600 bg-teal-500/10' },
];
const KIND = Object.fromEntries(KINDS.map((k) => [k.kind, k])) as Record<CalendarKind, (typeof KINDS)[number]>;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const DEFAULTS = { month: '', day: '', hide: '' };

const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const longDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const monthTitle = (first: string) => new Date(`${first}T00:00:00Z`).toLocaleDateString('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const time12 = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

export default function CalendarPage() {
  const { openQuickAdd } = useUi();
  const { filters, setFilters } = useUrlFilters(DEFAULTS);
  const today = todayManila();
  const first = /^\d{4}-\d{2}$/.test(filters.month) ? `${filters.month}-01` : startOfMonth(today);
  const selected = /^\d{4}-\d{2}-\d{2}$/.test(filters.day) ? filters.day : first.slice(0, 7) === today.slice(0, 7) ? today : first;
  const hidden = useMemo(() => new Set(filters.hide.split(',').filter(Boolean) as CalendarKind[]), [filters.hide]);

  // Six whole weeks, Sunday first (42 days, always within the server's 62-day limit).
  const gridStart = addDays(first, -weekday(first));
  const days = useMemo(() => Array.from({ length: 42 }, (_, i) => addDays(gridStart, i)), [gridStart]);
  const from = days[0];
  const to = days[41];

  const { data, isPending, isError, refetch } = useQuery({ queryKey: ['calendar', from, to], queryFn: () => api.calendar.events({ from, to }) });
  const visible = useMemo(() => (data ?? []).filter((e) => !hidden.has(e.kind)), [data, hidden]);
  const byDay = useMemo(() => {
    const m = new Map<string, CalendarEvent[]>();
    for (const e of visible) m.set(e.date, [...(m.get(e.date) ?? []), e]);
    return m;
  }, [visible]);
  const monthCounts = useMemo(() => {
    const c = new Map<CalendarKind, number>();
    for (const e of data ?? []) if (e.date.slice(0, 7) === first.slice(0, 7)) c.set(e.kind, (c.get(e.kind) ?? 0) + 1);
    return c;
  }, [data, first]);

  const goMonth = (delta: number) => setFilters({ month: addMonths(first, delta).slice(0, 7), day: '' });
  const toggle = (k: CalendarKind) => {
    const next = new Set(hidden);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    setFilters({ hide: [...next].join(',') });
  };
  const dayEvents = byDay.get(selected) ?? [];

  return (
    <div className="mx-auto max-w-[1200px] space-y-5">
      <PageHeader
        title="Calendar"
        subtitle="Appointments, tasks, premiums, birthdays, anniversaries, reviews, deliveries and follow-ups in one place."
        actions={
          <>
            <Button variant="secondary" leftIcon={<ListPlus className="h-4 w-4" />} onClick={() => openQuickAdd('task', { date: selected < today ? today : selected })}>Add task</Button>
            <Button variant="gold" leftIcon={<CalendarPlus className="h-4 w-4" />} onClick={() => openQuickAdd('event', { date: selected < today ? today : selected })}>Add appointment</Button>
          </>
        }
      />

      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        {KINDS.map(({ kind, label, dot }) => {
          const on = !hidden.has(kind);
          return (
            <button
              key={kind}
              aria-pressed={on}
              onClick={() => toggle(kind)}
              className={cn('flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1 transition-colors cursor-pointer', on ? 'bg-surface text-slate-800 ring-line' : 'bg-transparent text-slate-400 ring-line/60 line-through')}
            >
              <span className={cn('h-2 w-2 rounded-full', on ? dot : 'bg-slate-300')} aria-hidden />
              {label}
              {monthCounts.get(kind) ? <span className="text-slate-500">{monthCounts.get(kind)}</span> : null}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="min-w-0 overflow-hidden">
          <div className="flex items-center gap-2 border-b border-line px-4 py-3">
            <h2 className="flex-1 text-base font-semibold text-slate-900">{monthTitle(first)}</h2>
            <Button variant="secondary" size="sm" onClick={() => setFilters({ month: '', day: '' })}>Today</Button>
            <Button variant="ghost" size="sm" aria-label="Previous month" onClick={() => goMonth(-1)}><ChevronLeft className="h-4 w-4" /></Button>
            <Button variant="ghost" size="sm" aria-label="Next month" onClick={() => goMonth(1)}><ChevronRight className="h-4 w-4" /></Button>
          </div>
          {isError ? (
            <div className="p-4"><ErrorState inline title="Couldn't load the calendar" onRetry={() => void refetch()} /></div>
          ) : (
            <div role="grid" aria-label={`Calendar, ${monthTitle(first)}`}>
              <div className="grid grid-cols-7 border-b border-line bg-slate-50 text-center text-[11px] font-medium uppercase tracking-wide text-slate-500" role="row">
                {WEEKDAYS.map((d) => <div key={d} className="py-2" role="columnheader">{d}</div>)}
              </div>
              <div className="grid grid-cols-7">
                {days.map((iso, idx) => {
                  const inMonth = iso.slice(0, 7) === first.slice(0, 7);
                  const list = byDay.get(iso) ?? [];
                  const isToday = iso === today;
                  const isSelected = iso === selected;
                  return (
                    <button
                      key={iso}
                      role="gridcell"
                      aria-selected={isSelected}
                      aria-label={`${longDay(iso)}${list.length ? `, ${list.length} ${list.length === 1 ? 'item' : 'items'}` : ''}`}
                      onClick={() => setFilters({ day: iso, month: iso.slice(0, 7) })}
                      className={cn(
                        'flex min-h-[64px] flex-col items-stretch gap-1 border-line p-1.5 text-left transition-colors cursor-pointer sm:min-h-[104px]',
                        idx % 7 !== 6 && 'border-r',
                        idx < 35 && 'border-b',
                        inMonth ? 'bg-surface' : 'bg-slate-50/60',
                        isSelected ? 'bg-navy-500/10 ring-2 ring-inset ring-navy-500/50' : 'hover:bg-slate-50',
                      )}
                    >
                      <span className={cn('flex h-6 w-6 items-center justify-center self-start rounded-full text-xs font-medium', isToday ? 'bg-gold-500 text-white' : inMonth ? 'text-slate-800' : 'text-slate-400')}>
                        {Number(iso.slice(8))}
                      </span>
                      {isPending ? null : (
                        <>
                          {/* Phones: dots only. Wider screens: the first items, then "+N more". */}
                          <span className="flex flex-wrap gap-0.5 sm:hidden" aria-hidden>
                            {list.slice(0, 6).map((e) => <span key={e.id} className={cn('h-1.5 w-1.5 rounded-full', e.overdue ? 'bg-red-500' : KIND[e.kind].dot)} />)}
                          </span>
                          <span className="hidden flex-col gap-0.5 sm:flex" aria-hidden>
                            {list.slice(0, 3).map((e) => (
                              <span key={e.id} className={cn('flex items-center gap-1 truncate rounded px-1 py-px text-[11px] leading-4', e.done ? 'text-slate-400 line-through' : 'text-slate-700')}>
                                <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', e.overdue ? 'bg-red-500' : KIND[e.kind].dot)} />
                                <span className="truncate">{e.time ? `${time12(e.time).replace(':00', '')} ` : ''}{e.kind === 'birthday' && e.clientName ? `🎂 ${e.clientName}` : e.title}</span>
                              </span>
                            ))}
                            {list.length > 3 && <span className="px-1 text-[11px] text-slate-500">+{list.length - 3} more</span>}
                          </span>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </Card>

        <Card className="h-fit">
          <div className="border-b border-line px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">{selected === today ? 'Today' : longDay(selected).split(',')[0]}</h2>
            <p className="text-xs text-slate-500">{longDay(selected)}</p>
          </div>
          <div className="max-h-[560px] overflow-y-auto">
            {isPending ? (
              <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
            ) : dayEvents.length === 0 ? (
              <div className="py-8">
                <EmptyState icon={<CalendarClock className="h-5 w-5" />} title="Nothing on this day" description={hidden.size ? 'Some kinds are hidden by the filters.' : daysFromToday(selected) >= 0 ? 'Use “Add appointment” or “Add task” above — they start on this day.' : undefined} />
              </div>
            ) : (
              <ul className="divide-y divide-line" aria-label={`Items on ${longDay(selected)}`}>
                {dayEvents.map((e) => <EventRow key={e.id} e={e} />)}
              </ul>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

function EventRow({ e }: { e: CalendarEvent }) {
  const [open, setOpen] = useState(false);
  const k = KIND[e.kind];
  const Icon = k.icon;
  const inner = (
    <>
      <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', e.overdue ? 'bg-red-500/10 text-red-600' : k.tint)}>
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block text-sm font-medium', e.done ? 'text-slate-400 line-through' : 'text-slate-900')}>{e.title}</span>
        <span className="block truncate text-xs text-slate-500">
          {[e.time && time12(e.time), e.clientName, e.detail].filter(Boolean).join(' · ') || k.label}
        </span>
      </span>
      {e.overdue ? <Badge tone="danger">Overdue</Badge> : e.done ? <Badge tone="success">Done</Badge> : null}
    </>
  );
  const row = 'flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-slate-50';
  // Appointments have no page of their own: they open here, with their details, the client and a delete button.
  if (e.kind === 'appointment' && e.appointmentId) {
    return (
      <li>
        <button className={cn(row, 'cursor-pointer')} onClick={() => setOpen(true)}>{inner}</button>
        {open && <AppointmentDialog e={e} onClose={() => setOpen(false)} />}
      </li>
    );
  }
  return (
    <li>
      <Link to={e.href} className={row}>{inner}</Link>
    </li>
  );
}

function AppointmentDialog({ e, onClose }: { e: CalendarEvent; onClose: () => void }) {
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const remove = useCrmMutation((id: string) => api.appointments.remove(id));
  const when = `${longDay(e.date)}${e.time ? ` · ${time12(e.time)}` : ''}`;
  return (
    <>
      <Modal
        open={!confirm}
        onClose={onClose}
        title={e.title}
        description={e.appointmentType ?? 'Appointment'}
        footer={
          <>
            <Button variant="ghost" className="mr-auto text-red-600 hover:bg-red-500/10 hover:text-red-700" leftIcon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirm(true)}>Delete</Button>
            <Button variant="secondary" onClick={onClose}>Close</Button>
          </>
        }
      >
        <dl className="space-y-3 text-sm">
          <div className="flex gap-3">
            <dt className="w-20 shrink-0 text-slate-500">When</dt>
            <dd className="text-slate-900">{when}</dd>
          </div>
          <div className="flex gap-3">
            <dt className="w-20 shrink-0 text-slate-500">With</dt>
            <dd className="text-slate-900">
              {e.clientName ?? '—'}
              {e.clientId ? (
                <Link to={`/clients/${e.clientId}`} className="ml-2 inline-flex items-center gap-1 text-xs font-medium text-navy-600 hover:underline">
                  <UserRound className="h-3.5 w-3.5" /> Open client profile
                </Link>
              ) : (
                <span className="mt-0.5 block text-xs text-slate-500">Not linked to a client in AdvisorDesk (no client with this exact name).</span>
              )}
            </dd>
          </div>
          {e.notes && (
            <div className="flex gap-3">
              <dt className="w-20 shrink-0 text-slate-500">Notes</dt>
              <dd className="whitespace-pre-wrap text-slate-900">{e.notes}</dd>
            </div>
          )}
        </dl>
      </Modal>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Delete this appointment?"
        tone="danger"
        confirmLabel="Delete"
        loading={remove.isPending}
        consequences={[`${e.title} — ${when}`, 'It is removed from the calendar and the dashboard.']}
        onConfirm={() =>
          remove.mutate(e.appointmentId!, {
            onSuccess: () => {
              toast({ kind: 'info', title: 'Appointment deleted', description: e.title });
              onClose();
            },
            onError: (err) => toast({ kind: 'error', title: 'Could not delete the appointment', description: userMessage(err) }),
          })
        }
      />
    </>
  );
}
