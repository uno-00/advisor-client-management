import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Download, Eye, FileUp, Plus, Trash2, Wallet } from 'lucide-react';
import { DataTable, type Column, type SortState } from '@/components/data/DataTable';
import { FilterBar } from '@/components/data/FilterBar';
import { Pagination } from '@/components/data/Pagination';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/FormField';
import { EmptyState } from '@/components/ui/Feedback';
import { FileLink } from '@/components/ui/FileLink';
import { Menu } from '@/components/ui/Menu';
import { Modal } from '@/components/ui/Modal';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { PageHeader, StatRow, StatTile } from '@/components/layout/PageParts';
import { useToast } from '@/context/ToastContext';
import { METHOD_LABEL } from '@/features/policies/constants';
import { usePaymentSummary, usePayments, useRecordPayment, useRemovePayment, useVerifyPayment } from '@/features/modules/hooks';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { api, userMessage, isLiveApi } from '@/services';
import { downloadCsv, toCsv } from '@/lib/csv';
import { ACCEPT_ATTR, toUpload, validateUpload } from '@/lib/files';
import { toFieldErrors } from '@/lib/formErrors';
import { dayOffset, todayManila } from '@/lib/manila';
import { centsToPesos, formatPeso, pesosToCents } from '@/lib/money';
import { formatDate } from '@/lib/utils';
import type { PaymentMethod, PremiumStatus } from '@/types/domain';
import type { PaymentFilterStatus, PaymentListParams, PaymentRow } from '@/types/modules';

export const PREMIUM_LABEL: Record<PremiumStatus, string> = { paid: 'Paid', pending_verification: 'Pending verification', partial: 'Partial', overdue: 'Overdue', not_yet_due: 'Not yet due' };
export const PREMIUM_TONE: Record<PremiumStatus, 'success' | 'warning' | 'danger' | 'neutral'> = { paid: 'success', pending_verification: 'warning', partial: 'warning', overdue: 'danger', not_yet_due: 'neutral' };

const DEFAULTS = { q: '', status: 'all', sort: 'dueDate', dir: 'asc', page: '1', perPage: '25' };

function PremiumBadges({ r }: { r: PaymentRow }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <StatusBadge tone={PREMIUM_TONE[r.status]} label={PREMIUM_LABEL[r.status]} />
      {r.overdue && r.status === 'partial' && <StatusBadge tone="danger" label={`${r.daysOverdue}d late`} />}
      {r.status === 'overdue' && <span className="text-xs text-red-600">{r.daysOverdue} days</span>}
    </div>
  );
}

export default function PaymentsPage() {
  const toast = useToast();
  const { filters, setFilters, reset, activeCount } = useUrlFilters(DEFAULTS);
  const [recording, setRecording] = useState<PaymentRow | null>(null);
  const [viewing, setViewing] = useState<PaymentRow | null>(null);

  const params: PaymentListParams = useMemo(
    () => ({ q: filters.q, status: filters.status as PaymentFilterStatus, sort: filters.sort as PaymentListParams['sort'], dir: filters.dir as 'asc' | 'desc', page: Number(filters.page) || 1, perPage: Number(filters.perPage) || 25 }),
    [filters],
  );
  const { data, isPending, isError, refetch, isFetching } = usePayments(params);
  const { data: summary } = usePaymentSummary();
  const rows = data?.data ?? [];
  const sort: SortState = { key: filters.sort, dir: filters.dir as 'asc' | 'desc' };
  const filtered = activeCount > 0 || !!filters.q;
  // Keep the open detail in sync with refreshed data.
  const viewingRow = viewing ? rows.find((r) => r.installmentId === viewing.installmentId) ?? viewing : null;

  const exportCsv = async () => {
    try {
      const { page: _p, perPage: _pp, ...rest } = params;
      const all = await api.payments.listAll(rest);
      downloadCsv(
        `premiums-${todayManila()}.csv`,
        toCsv(
          ['Policy number', 'Owner', 'Installment', 'Due date', 'Amount (PHP)', 'Received (PHP)', 'Balance (PHP)', 'Status', 'Days overdue'],
          all.map((r) => [r.policyNumber, r.ownerName, r.installmentNo, r.dueDate, centsToPesos(r.amountCents), centsToPesos(r.paidCents), centsToPesos(r.balanceCents), PREMIUM_LABEL[r.status], r.daysOverdue]),
        ),
      );
      toast({ kind: 'success', title: 'Export ready', description: `${all.length} installments exported.` });
    } catch (e) {
      toast({ kind: 'error', title: 'Export failed', description: userMessage(e) });
    }
  };

  const columns: Column<PaymentRow>[] = [
    {
      key: 'owner',
      header: 'Policy',
      sortable: true,
      cell: (r) => (
        <div className="min-w-0">
          <Link to={`/policies/${r.policyId}`} className="font-medium text-navy-700 hover:underline" onClick={(e) => e.stopPropagation()}>{r.policyNumber}</Link>
          <p className="truncate text-xs text-slate-500">{r.ownerName} · #{r.installmentNo}</p>
        </div>
      ),
    },
    { key: 'dueDate', header: 'Due date', sortable: true, cell: (r) => <span className="text-sm">{formatDate(r.dueDate)}</span> },
    { key: 'amount', header: 'Amount', sortable: true, className: 'text-right', cell: (r) => <div className="tabular-nums"><p>{formatPeso(r.amountCents)}</p>{r.paidCents > 0 && r.balanceCents > 0 && <p className="text-xs text-slate-500">{formatPeso(r.balanceCents)} left</p>}</div> },
    { key: 'status', header: 'Status', sortable: true, cell: (r) => <PremiumBadges r={r} /> },
  ];

  const counts = summary?.counts;

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <PageHeader
        title="Premium Payments"
        subtitle="Record payments, check receipts and verify them. A late premium never changes a policy's status."
        actions={<Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={() => void exportCsv()}>Export</Button>}
      />

      <StatRow>
        <StatTile label="Due this month" value={summary ? formatPeso(summary.dueThisMonthCents) : '—'} />
        <StatTile label="Collected this month" value={summary ? formatPeso(summary.collectedThisMonthCents) : '—'} hint="Verified payments" tone="success" />
        <StatTile label="Overdue" value={summary ? formatPeso(summary.overdueCents) : '—'} hint={summary ? `${summary.overdueCount} installments` : undefined} tone={summary?.overdueCount ? 'danger' : 'neutral'} />
        <StatTile label="Needs verification" value={counts ? counts.pending_verification : '—'} hint="Paid, receipt not yet checked" tone={counts?.pending_verification ? 'warning' : 'neutral'} />
      </StatRow>

      <FilterBar search={filters.q} onSearchChange={(q) => setFilters({ q })} searchPlaceholder="Search policy number or owner" activeCount={activeCount} onClear={reset}>
        <Select aria-label="Payment status" className="w-auto min-w-48" value={filters.status} onChange={(e) => setFilters({ status: e.target.value })}>
          <option value="all">All statuses</option>
          <option value="overdue">Overdue (incl. partial)</option>
          {(Object.keys(PREMIUM_LABEL) as PremiumStatus[]).map((k) => (
            <option key={k} value={k}>{PREMIUM_LABEL[k]}{counts ? ` (${counts[k]})` : ''}</option>
          ))}
        </Select>
      </FilterBar>

      {isError ? (
        <ErrorState inline title="Couldn't load premiums" description="Your data is safe. Try again." onRetry={() => void refetch()} />
      ) : (
        <div className={isFetching && !isPending ? 'opacity-70 transition-opacity' : 'transition-opacity'}>
          <DataTable
            caption="Premium installments"
            columns={columns}
            data={rows}
            rowKey={(r) => r.installmentId}
            loading={isPending}
            sort={sort}
            onSortChange={(s) => setFilters({ sort: s.key, dir: s.dir })}
            onRowClick={(r) => setViewing(r)}
            empty={<EmptyState icon={<Wallet className="h-5 w-5" />} title={filtered ? 'No installments match your filters' : 'No premiums to track yet'} action={filtered ? <Button size="sm" variant="secondary" onClick={reset}>Clear filters</Button> : undefined} />}
            mobileCard={(r) => (
              <button className="block w-full text-left" onClick={() => setViewing(r)}>
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium text-navy-700">{r.policyNumber}</p>
                  <PremiumBadges r={r} />
                </div>
                <p className="mt-1 text-xs text-slate-500">{r.ownerName} · due {formatDate(r.dueDate)} · {formatPeso(r.amountCents)}</p>
              </button>
            )}
            rowActions={(r) => (
              <Menu
                label={`Actions for ${r.policyNumber} installment ${r.installmentNo}`}
                items={[
                  { label: 'Record payment', icon: <Plus className="h-4 w-4" />, onSelect: () => setRecording(r), disabled: r.balanceCents === 0 },
                  { label: 'View payments', icon: <Eye className="h-4 w-4" />, onSelect: () => setViewing(r) },
                ]}
              />
            )}
          />
          {data && data.meta.total > 0 && <Pagination page={data.meta.page} perPage={data.meta.perPage} total={data.meta.total} onPageChange={(p) => setFilters({ page: String(p) })} onPerPageChange={(n) => setFilters({ perPage: String(n), page: '1' })} />}
        </div>
      )}

      <RecordPaymentModal row={recording} onClose={() => setRecording(null)} />
      <PaymentsDetailModal row={viewingRow} onClose={() => setViewing(null)} onRecord={(r) => { setViewing(null); setRecording(r); }} />
    </div>
  );
}

export function RecordPaymentModal({ row, onClose }: { row: PaymentRow | null; onClose: () => void }) {
  const toast = useToast();
  const record = useRecordPayment();
  const fileRef = useRef<HTMLInputElement>(null);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayManila());
  const [method, setMethod] = useState<PaymentMethod>('gcash');
  const [reference, setReference] = useState('');
  const [receipt, setReceipt] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [openFor, setOpenFor] = useState<string | null>(null);

  // Reset the form each time it opens for a different installment.
  if (row && openFor !== row.installmentId) {
    setOpenFor(row.installmentId);
    setAmount(centsToPesos(row.balanceCents));
    setDate(todayManila());
    setReference('');
    setReceipt(null);
    setErrors({});
  }
  if (!row && openFor) setOpenFor(null);

  const submit = async () => {
    if (!row) return;
    const e: Record<string, string> = {};
    const cents = pesosToCents(amount);
    if (cents === null || cents <= 0) e.amountCents = 'Enter the amount received, e.g. 2,500.00';
    if (!date) e.date = 'Enter the payment date';
    if (receipt) {
      const check = validateUpload(receipt);
      if (!check.ok) e.receipt = check.error!;
    }
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      await record.mutateAsync({ installmentId: row.installmentId, input: { amountCents: cents!, date, method, reference: reference || undefined, receipt: receipt ? await toUpload(receipt, isLiveApi) : undefined } });
      toast({ kind: 'success', title: 'Payment recorded', description: `${formatPeso(cents!)} for ${row.policyNumber}. Verify it once you have checked the receipt.` });
      onClose();
    } catch (err) {
      const fe = toFieldErrors(err);
      if (fe) setErrors(fe);
      else toast({ kind: 'error', title: 'Could not record the payment', description: userMessage(err) });
    }
  };

  return (
    <Modal
      open={!!row}
      onClose={onClose}
      title="Record payment"
      description={row ? `${row.policyNumber} · ${row.ownerName} · installment #${row.installmentNo} due ${formatDate(row.dueDate)}` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={record.isPending} onClick={() => void submit()}>Save payment</Button>
        </>
      }
    >
      {row && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount received (₱)" htmlFor="pay-amount" required error={errors.amountCents} hint={`Balance ${formatPeso(row.balanceCents)}`}>
            <Input id="pay-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={errors.amountCents} />
          </Field>
          <Field label="Payment date" htmlFor="pay-date" required error={errors.date}>
            <Input id="pay-date" type="date" max={dayOffset(0)} value={date} onChange={(e) => setDate(e.target.value)} error={errors.date} />
          </Field>
          <Field label="Method" htmlFor="pay-method">
            <Select id="pay-method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Reference no." htmlFor="pay-ref" error={errors.reference}>
            <Input id="pay-ref" maxLength={60} value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Receipt (optional)" htmlFor="pay-receipt" error={errors.receipt} hint={isLiveApi ? 'PDF, JPG, PNG or DOCX up to 5 MB. Saved privately on this computer.' : 'PDF, JPG, PNG or DOCX up to 5 MB. Demo mode: only the file name and size are recorded.'}>
              <div className="flex items-center gap-3">
                <input ref={fileRef} id="pay-receipt" type="file" accept={ACCEPT_ATTR} className="sr-only" onChange={(e) => setReceipt(e.target.files?.[0] ?? null)} />
                <Button type="button" size="sm" variant="secondary" leftIcon={<FileUp className="h-4 w-4" />} onClick={() => fileRef.current?.click()}>Choose file</Button>
                <span className="truncate text-sm text-slate-600">{receipt?.name ?? 'No file chosen'}</span>
              </div>
            </Field>
          </div>
          <p className="text-xs text-slate-500 sm:col-span-2">New payments show as “Pending verification” until you verify them against the receipt or bank statement.</p>
        </div>
      )}
    </Modal>
  );
}

function PaymentsDetailModal({ row, onClose, onRecord }: { row: PaymentRow | null; onClose: () => void; onRecord: (r: PaymentRow) => void }) {
  const toast = useToast();
  const verify = useVerifyPayment();
  const remove = useRemovePayment();
  return (
    <Modal
      open={!!row}
      onClose={onClose}
      title={row ? `${row.policyNumber} · installment #${row.installmentNo}` : ''}
      description={row ? `${row.ownerName} · due ${formatDate(row.dueDate)} · ${formatPeso(row.amountCents)}` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Close</Button>
          {row && row.balanceCents > 0 && <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => onRecord(row)}>Record payment</Button>}
        </>
      }
    >
      {row && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-sm">
            <PremiumBadges r={row} />
            <span className="tabular-nums text-slate-600">Received {formatPeso(row.paidCents)} · balance {formatPeso(row.balanceCents)}</span>
          </div>
          {row.payments.length === 0 ? (
            <p className="rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-500">No payments recorded for this installment.</p>
          ) : (
            <ul className="divide-y divide-line rounded-xl border border-line">
              {row.payments.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium tabular-nums text-slate-800">{formatPeso(p.amountCents)} <span className="font-normal text-slate-500">· {METHOD_LABEL[p.method]} · {formatDate(p.date)}</span></p>
                    <p className="text-xs text-slate-500">{p.reference ? `Ref ${p.reference}` : 'No reference'}{p.receiptName ? <> · receipt <FileLink name={p.receiptName} url={p.receiptUrl} /></> : null}</p>
                  </div>
                  {p.verified ? (
                    <StatusBadge tone="success" label="Verified" />
                  ) : (
                    <>
                      <Button size="sm" variant="secondary" leftIcon={<CheckCircle2 className="h-4 w-4" />} loading={verify.isPending} onClick={() => verify.mutate({ installmentId: row.installmentId, paymentId: p.id }, { onSuccess: () => toast({ kind: 'success', title: 'Payment verified' }), onError: (e) => toast({ kind: 'error', title: 'Could not verify', description: userMessage(e) }) })}>
                        Verify
                      </Button>
                      <button className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer" aria-label={`Remove unverified payment of ${formatPeso(p.amountCents)}`} onClick={() => remove.mutate({ installmentId: row.installmentId, paymentId: p.id }, { onSuccess: () => toast({ kind: 'info', title: 'Payment removed' }), onError: (e) => toast({ kind: 'error', title: 'Could not remove', description: userMessage(e) }) })}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}
