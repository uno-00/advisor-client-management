import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, Mail, MessageSquarePlus, ShieldAlert, Wallet } from 'lucide-react';
import { DataTable, type Column } from '@/components/data/DataTable';
import { FilterBar } from '@/components/data/FilterBar';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/FormField';
import { EmptyState } from '@/components/ui/Feedback';
import { Menu } from '@/components/ui/Menu';
import { Modal } from '@/components/ui/Modal';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { Notice, PageHeader, StatRow, StatTile } from '@/components/layout/PageParts';
import { useToast } from '@/context/ToastContext';
import { useAddFollowUp, useFollowUps, useLapses, usePrepareReminder, useSettings } from '@/features/modules/hooks';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { userMessage } from '@/services';
import { toFieldErrors } from '@/lib/formErrors';
import { dayOffset } from '@/lib/manila';
import { formatPeso } from '@/lib/money';
import { formatPhone } from '@/lib/phone';
import { formatDate, timeAgo } from '@/lib/utils';
import type { FollowUpChannel, LapseRisk, LapseRow } from '@/types/modules';

const DEFAULTS = { q: '', risk: 'all' };
const CHANNEL_LABEL: Record<FollowUpChannel, string> = { call: 'Call', sms: 'SMS', email: 'Email', visit: 'Visit' };

export default function LapsesPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { filters, setFilters, reset, activeCount } = useUrlFilters(DEFAULTS);
  const params = useMemo(() => ({ q: filters.q, risk: filters.risk as LapseRisk | 'all' }), [filters]);
  const { data = [], isPending, isError, refetch } = useLapses(params);
  const { data: settings } = useSettings();
  const remind = usePrepareReminder();
  const [logging, setLogging] = useState<LapseRow | null>(null);

  const critical = data.filter((r) => r.risk === 'critical').length;
  const balance = data.reduce((s, r) => s + r.balanceCents, 0);
  const contacted = data.filter((r) => r.lastFollowUp).length;
  const threshold = settings?.automation.lapseThresholdDays ?? 5;

  const columns: Column<LapseRow>[] = [
    {
      key: 'policy',
      header: 'Policy',
      cell: (r) => (
        <div className="min-w-0">
          <Link to={`/policies/${r.policyId}`} className="font-medium text-navy-700 hover:underline" onClick={(e) => e.stopPropagation()}>{r.policyNumber}</Link>
          <p className="truncate text-xs text-slate-500">{r.productName}</p>
        </div>
      ),
    },
    {
      key: 'owner',
      header: 'Owner',
      cell: (r) => (
        <div className="min-w-0 text-sm">
          <Link to={`/clients/${r.ownerId}`} className="text-slate-800 hover:underline" onClick={(e) => e.stopPropagation()}>{r.ownerName}</Link>
          <p className="text-xs text-slate-500">{r.ownerPhone ? formatPhone(r.ownerPhone) : 'No mobile'}</p>
        </div>
      ),
    },
    { key: 'days', header: 'Days unpaid', className: 'text-right', cell: (r) => <div className="tabular-nums"><p className="font-semibold text-slate-900">{r.daysOverdue}</p><p className="text-xs text-slate-500">since {formatDate(r.dueDate, { month: 'short', day: 'numeric' })}</p></div> },
    { key: 'balance', header: 'Unpaid', className: 'text-right', cell: (r) => <div className="tabular-nums"><p>{formatPeso(r.balanceCents)}</p>{r.overdueCount > 1 && <p className="text-xs text-slate-500">{r.overdueCount} installments</p>}</div> },
    { key: 'risk', header: 'Risk', cell: (r) => (r.risk === 'critical' ? <StatusBadge tone="danger" label="Critical" /> : <StatusBadge tone="warning" label="Anticipated lapse" />) },
    {
      key: 'follow',
      header: 'Last follow-up',
      hideBelowMd: true,
      cell: (r) =>
        r.lastFollowUp ? (
          <div className="text-xs">
            <p className="text-slate-700">{CHANNEL_LABEL[r.lastFollowUp.channel]} · {timeAgo(r.lastFollowUp.at)}</p>
            {r.promisedDate ? <p className="text-emerald-700">Promised {formatDate(r.promisedDate, { month: 'short', day: 'numeric' })}</p> : <p className="truncate text-slate-500">{r.lastFollowUp.note}</p>}
          </div>
        ) : (
          <span className="text-xs text-slate-400">None yet</span>
        ),
    },
  ];

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <PageHeader title="Anticipated Lapses" subtitle={`Policies with a premium unpaid for ${threshold} or more days. Act early: call, remind, record payment.`} />

      <Notice tone="warning">
        This is a warning list only. <strong>Nothing here lapses a policy.</strong> If a policy does lapse, you change its status yourself on the policy page.
      </Notice>

      <StatRow>
        <StatTile label="Policies flagged" value={data.length} tone={data.length ? 'warning' : 'neutral'} />
        <StatTile label="Critical" value={critical} hint="Near or past the 31-day grace period" tone={critical ? 'danger' : 'neutral'} />
        <StatTile label="Unpaid total" value={formatPeso(balance)} />
        <StatTile label="Contacted" value={`${contacted} of ${data.length}`} />
      </StatRow>

      <FilterBar search={filters.q} onSearchChange={(q) => setFilters({ q })} searchPlaceholder="Search policy number or owner" activeCount={activeCount} onClear={reset}>
        <Select aria-label="Risk" className="w-auto min-w-44" value={filters.risk} onChange={(e) => setFilters({ risk: e.target.value })}>
          <option value="all">All risk levels</option>
          <option value="anticipated">Anticipated lapse</option>
          <option value="critical">Critical</option>
        </Select>
      </FilterBar>

      {isError ? (
        <ErrorState inline title="Couldn't load the lapse list" onRetry={() => void refetch()} />
      ) : (
        <DataTable
          caption="Anticipated lapses"
          columns={columns}
          data={data}
          rowKey={(r) => r.policyId}
          loading={isPending}
          onRowClick={(r) => setLogging(r)}
          empty={<EmptyState icon={<ShieldAlert className="h-5 w-5" />} title={activeCount || filters.q ? 'No policies match your filters' : 'No policies at risk'} description={activeCount || filters.q ? undefined : 'Every premium is within the threshold. Nice work.'} />}
          mobileCard={(r) => (
            <button className="block w-full text-left" onClick={() => setLogging(r)}>
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium text-navy-700">{r.policyNumber}</p>
                {r.risk === 'critical' ? <StatusBadge tone="danger" label="Critical" /> : <StatusBadge tone="warning" label="Anticipated" />}
              </div>
              <p className="mt-1 text-xs text-slate-500">{r.ownerName} · {r.daysOverdue} days · {formatPeso(r.balanceCents)}</p>
            </button>
          )}
          rowActions={(r) => (
            <Menu
              label={`Actions for ${r.policyNumber}`}
              items={[
                { label: 'Log follow-up', icon: <MessageSquarePlus className="h-4 w-4" />, onSelect: () => setLogging(r) },
                {
                  label: r.pendingDraftId ? 'Reminder awaiting approval' : 'Prepare reminder email',
                  icon: <Mail className="h-4 w-4" />,
                  disabled: !!r.pendingDraftId,
                  onSelect: () => remind.mutate(r.installmentId, { onSuccess: () => toast({ kind: 'success', title: 'Reminder drafted', description: 'Review and approve it in the Email Center. Nothing is sent until you do.' }), onError: (e) => toast({ kind: 'error', title: 'Could not prepare the reminder', description: userMessage(e) }) }),
                },
                { label: 'Record payment', icon: <Wallet className="h-4 w-4" />, onSelect: () => navigate(`/payments?q=${encodeURIComponent(r.policyNumber)}&status=overdue`) },
                { label: 'View policy', icon: <Eye className="h-4 w-4" />, onSelect: () => navigate(`/policies/${r.policyId}`) },
              ]}
            />
          )}
        />
      )}

      <FollowUpModal row={logging} onClose={() => setLogging(null)} />
    </div>
  );
}

function FollowUpModal({ row, onClose }: { row: LapseRow | null; onClose: () => void }) {
  const toast = useToast();
  const add = useAddFollowUp();
  const { data: history = [] } = useFollowUps(row?.installmentId);
  const [channel, setChannel] = useState<FollowUpChannel>('call');
  const [note, setNote] = useState('');
  const [promised, setPromised] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const close = () => {
    setNote('');
    setPromised('');
    setErrors({});
    onClose();
  };

  const save = async () => {
    if (!row) return;
    if (note.trim().length < 3) return setErrors({ note: 'Write a short note (at least 3 characters).' });
    try {
      await add.mutateAsync({ installmentId: row.installmentId, input: { channel, note, promisedDate: promised || undefined } });
      toast({ kind: 'success', title: 'Follow-up saved', description: row.ownerName });
      close();
    } catch (e) {
      const fe = toFieldErrors(e);
      if (fe) setErrors(fe);
      else toast({ kind: 'error', title: 'Could not save', description: userMessage(e) });
    }
  };

  return (
    <Modal
      open={!!row}
      onClose={close}
      title={row ? `Follow up: ${row.ownerName}` : ''}
      description={row ? `${row.policyNumber} · ${formatPeso(row.balanceCents)} unpaid for ${row.daysOverdue} days` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={close}>Close</Button>
          <Button loading={add.isPending} onClick={() => void save()}>Save follow-up</Button>
        </>
      }
    >
      {row && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="How did you reach them?" htmlFor="fu-channel">
              <Select id="fu-channel" value={channel} onChange={(e) => setChannel(e.target.value as FollowUpChannel)}>
                {Object.entries(CHANNEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
            <Field label="Promised payment date" htmlFor="fu-promised" error={errors.promisedDate} hint="Optional">
              <Input id="fu-promised" type="date" min={dayOffset(0)} max={dayOffset(60)} value={promised} onChange={(e) => setPromised(e.target.value)} error={errors.promisedDate} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Note" htmlFor="fu-note" required error={errors.note}>
                <Textarea id="fu-note" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Will pay on the 15th via GCash" error={errors.note} />
              </Field>
            </div>
          </div>
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Follow-up history</h3>
            {history.length === 0 ? (
              <p className="text-sm text-slate-500">No follow-ups recorded yet.</p>
            ) : (
              <ul className="max-h-48 space-y-2 overflow-auto">
                {history.map((h) => (
                  <li key={h.id} className="rounded-lg bg-slate-50 px-3 py-2 text-sm">
                    <p className="text-slate-800">{h.note}</p>
                    <p className="text-xs text-slate-500">{CHANNEL_LABEL[h.channel]} · {timeAgo(h.at)}{h.promisedDate ? ` · promised ${formatDate(h.promisedDate)}` : ''}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
