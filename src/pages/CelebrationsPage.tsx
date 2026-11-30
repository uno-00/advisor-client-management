import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Cake, FileText, Mail } from 'lucide-react';
import { FilterBar } from '@/components/data/FilterBar';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Select } from '@/components/ui/FormField';
import { EmptyState, Skeleton } from '@/components/ui/Feedback';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { Notice, PageHeader, SegmentTabs, StatRow, StatTile } from '@/components/layout/PageParts';
import { useToast } from '@/context/ToastContext';
import { MONTHS } from '@/features/clients/constants';
import { useCelebrations, usePrepareGreeting } from '@/features/modules/hooks';
import { ClientUpdatesPanel } from '@/features/updates/ClientUpdatesPanel';
import { Tabs } from '@/components/ui/Tabs';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { userMessage } from '@/services';
import { formatDate, relativeDay } from '@/lib/utils';
import type { CelebrationKind, CelebrationRow } from '@/types/modules';

const DEFAULTS = { view: 'upcoming', type: 'all', within: '30', month: '', q: '' };
const DRAFT_LABEL = { pending_approval: 'Awaiting your approval', approved: 'Approved', sent: 'Sent', rejected: 'Rejected', cancelled: 'Cancelled' } as const;

export default function CelebrationsPage() {
  const toast = useToast();
  const { filters, setFilters, reset, activeCount } = useUrlFilters(DEFAULTS);
  const params = useMemo(
    () => ({ type: filters.type as CelebrationKind | 'all', withinDays: Number(filters.within) || 30, month: filters.month ? Number(filters.month) : undefined, q: filters.q }),
    [filters],
  );
  const { data = [], isPending, isError, refetch } = useCelebrations(params);
  const prepare = usePrepareGreeting();

  const groups = useMemo(() => {
    const m = new Map<string, CelebrationRow[]>();
    data.forEach((r) => m.set(r.date, [...(m.get(r.date) ?? []), r]));
    return [...m.entries()];
  }, [data]);

  const birthdays = data.filter((r) => r.kind === 'birthday').length;
  const today = data.filter((r) => r.daysUntil === 0).length;
  const drafted = data.filter((r) => r.draftId).length;

  const greet = (r: CelebrationRow) =>
    prepare.mutate(r.key, {
      onSuccess: () => toast({ kind: 'success', title: 'Greeting drafted', description: `For ${r.clientName}. Review and approve it in the Email Center — nothing is sent until you do.` }),
      onError: (e) => toast({ kind: 'error', title: 'Could not prepare the greeting', description: userMessage(e) }),
    });

  return (
    <div className="mx-auto max-w-[1100px] space-y-5">
      <PageHeader title="Greetings/Updates" subtitle="Greet clients on their birthdays and anniversaries, and send updates to many clients at once." actions={<Link to="/email"><Button variant="secondary" leftIcon={<Mail className="h-4 w-4" />}>Email Center</Button></Link>} />

      <Tabs
        label="Birthdays and client updates"
        value={filters.view === 'updates' ? 'updates' : 'upcoming'}
        onChange={(v) => setFilters({ view: v })}
        tabs={[
          { key: 'upcoming', label: 'Birthdays & anniversaries' },
          { key: 'updates', label: 'Client updates' },
        ]}
      />

      {filters.view === 'updates' ? (
        <div role="tabpanel"><ClientUpdatesPanel /></div>
      ) : (
      <>
      <StatRow>
        <StatTile label="In this view" value={data.length} />
        <StatTile label="Birthdays" value={birthdays} />
        <StatTile label="Anniversaries" value={data.length - birthdays} />
        <StatTile label="Today" value={today} tone={today ? 'warning' : 'neutral'} hint={`${drafted} greeting${drafted === 1 ? '' : 's'} drafted`} />
      </StatRow>

      <Notice>Greetings are prepared as drafts. Nothing is emailed until you approve it in the Email Center.</Notice>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <SegmentTabs label="Occasion" value={filters.type as 'all' | CelebrationKind} onChange={(type) => setFilters({ type })} items={[{ key: 'all', label: 'All' }, { key: 'birthday', label: 'Birthdays' }, { key: 'anniversary', label: 'Anniversaries' }]} />
        <div className="flex-1">
          <FilterBar search={filters.q} onSearchChange={(q) => setFilters({ q })} searchPlaceholder="Search client or policy" activeCount={activeCount} onClear={reset}>
            <Select aria-label="Time range" className="w-auto min-w-40" value={filters.month ? '' : filters.within} disabled={!!filters.month} onChange={(e) => setFilters({ within: e.target.value })}>
              <option value="0">Today</option>
              <option value="7">Next 7 days</option>
              <option value="30">Next 30 days</option>
              <option value="90">Next 90 days</option>
              <option value="365">Next 12 months</option>
            </Select>
            <Select aria-label="Month" className="w-auto min-w-36" value={filters.month} onChange={(e) => setFilters({ month: e.target.value })}>
              <option value="">Any month</option>
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </Select>
          </FilterBar>
        </div>
      </div>

      {isError ? (
        <ErrorState inline title="Couldn't load celebrations" onRetry={() => void refetch()} />
      ) : isPending ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 w-full" />)}</div>
      ) : groups.length === 0 ? (
        <Card className="py-6"><EmptyState icon={<Cake className="h-5 w-5" />} title="Nothing in this range" description="Try a longer range or another month." /></Card>
      ) : (
        <div className="space-y-4">
          {groups.map(([date, rows]) => (
            <section key={date} aria-label={formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}>
              <h2 className="mb-2 text-sm font-semibold text-slate-700">
                {formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })} <span className="font-normal text-slate-500">· {relativeDay(date)}</span>
              </h2>
              <Card>
                <ul className="divide-y divide-line">
                  {rows.map((r) => (
                    <li key={r.key} className="flex flex-wrap items-center gap-3 px-4 py-3">
                      <Avatar name={r.clientName} size="sm" />
                      <div className="min-w-0 flex-1">
                        <Link to={`/clients/${r.clientId}`} className="font-medium text-slate-900 hover:underline">{r.clientName}</Link>
                        <p className="flex items-center gap-1.5 text-xs text-slate-500">
                          {r.kind === 'birthday' ? (
                            <><Cake className="h-3.5 w-3.5 text-gold-500" /> Turns {r.years}</>
                          ) : (
                            <><FileText className="h-3.5 w-3.5 text-navy-500" /> {r.years}-year anniversary · <Link to={`/policies/${r.policyId}`} className="hover:underline">{r.policyNumber}</Link> {r.productName}</>
                          )}
                          {!r.email && <span className="text-amber-700"> · no email on file</span>}
                        </p>
                      </div>
                      {r.draftStatus ? (
                        <Link to="/email"><StatusBadge tone={r.draftStatus === 'sent' ? 'success' : r.draftStatus === 'pending_approval' ? 'warning' : 'neutral'} label={DRAFT_LABEL[r.draftStatus]} /></Link>
                      ) : (
                        <Button size="sm" variant="secondary" leftIcon={<Mail className="h-4 w-4" />} disabled={!r.email} loading={prepare.isPending && prepare.variables === r.key} onClick={() => greet(r)}>
                          Prepare greeting
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          ))}
        </div>
      )}
      </>
      )}
    </div>
  );
}
