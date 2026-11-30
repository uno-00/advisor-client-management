import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, HeartHandshake, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { DataTable, type Column } from '@/components/data/DataTable';
import { FilterBar } from '@/components/data/FilterBar';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/FormField';
import { EmptyState } from '@/components/ui/Feedback';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { QuickFormModal } from '@/components/feedback/QuickFormModal';
import { PageHeader, SegmentTabs, StatRow, StatTile } from '@/components/layout/PageParts';
import { useToast } from '@/context/ToastContext';
import { useAfterSales, useClientOptions, useCompleteAfterSales, useCreateAfterSales, usePolicyOptions, useRemoveAfterSales, useReopenAfterSales } from '@/features/modules/hooks';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { userMessage } from '@/services';
import { toFieldErrors } from '@/lib/formErrors';
import { dayOffset } from '@/lib/manila';
import { formatDate, relativeDay } from '@/lib/utils';
import type { AfterSalesRow, AfterSalesType } from '@/types/modules';

type Tab = 'open' | 'overdue' | 'done' | 'all';
const DEFAULTS = { tab: 'open', q: '' };
export const AFTER_SALES_LABEL: Record<AfterSalesType, string> = { welcome_call: 'Welcome call', thank_you: 'Thank-you note', check_in: 'Check-in', service_request: 'Service request', customer_info_update: 'Customer info update', claim_assistance: 'Claim assistance' };

export default function AfterSalesPage() {
  const toast = useToast();
  const { filters, setFilters, reset } = useUrlFilters(DEFAULTS);
  const tab = filters.tab as Tab;
  const { data = [], isPending, isError, refetch } = useAfterSales({ status: tab, q: filters.q });
  const { data: all = [] } = useAfterSales({ status: 'all' });
  const complete = useCompleteAfterSales();
  const reopen = useReopenAfterSales();
  const remove = useRemoveAfterSales();
  const [adding, setAdding] = useState(false);
  const [completing, setCompleting] = useState<AfterSalesRow | null>(null);
  const [deleting, setDeleting] = useState<AfterSalesRow | null>(null);

  const open = all.filter((a) => a.status === 'open').length;
  const overdue = all.filter((a) => a.overdue).length;
  const dueWeek = all.filter((a) => a.status === 'open' && !a.overdue && a.dueDate <= dayOffset(7)).length;

  const menuFor = (r: AfterSalesRow): MenuItem[] => [
    r.status === 'open'
      ? { label: 'Mark done', icon: <CheckCircle2 className="h-4 w-4" />, onSelect: () => setCompleting(r) }
      : { label: 'Reopen', icon: <RotateCcw className="h-4 w-4" />, onSelect: () => reopen.mutate(r.id, { onSuccess: () => toast({ kind: 'info', title: 'Reopened' }) }) },
    { label: 'Delete', icon: <Trash2 className="h-4 w-4" />, danger: true, onSelect: () => setDeleting(r) },
  ];

  const columns: Column<AfterSalesRow>[] = [
    {
      key: 'client',
      header: 'Client',
      cell: (r) => (
        <div className="min-w-0">
          <Link to={`/clients/${r.clientId}`} className="font-medium text-slate-900 hover:underline">{r.clientName}</Link>
          {r.policyNumber && <p className="text-xs text-slate-500"><Link to={`/policies/${r.policyId}`} className="hover:underline">{r.policyNumber}</Link></p>}
        </div>
      ),
    },
    { key: 'type', header: 'Follow-up', cell: (r) => <span className="text-sm text-slate-800">{AFTER_SALES_LABEL[r.type]}</span> },
    { key: 'due', header: 'Due', cell: (r) => <div className="text-sm"><p>{formatDate(r.dueDate)}</p>{r.status === 'open' && <p className="text-xs text-slate-500">{relativeDay(r.dueDate)}</p>}</div> },
    { key: 'status', header: 'Status', cell: (r) => (r.status === 'done' ? <StatusBadge tone="success" label="Done" /> : r.overdue ? <StatusBadge tone="danger" label="Overdue" /> : <StatusBadge tone="warning" label="Open" />) },
    { key: 'notes', header: 'Notes', hideBelowMd: true, cell: (r) => <span className="line-clamp-2 text-xs text-slate-600">{r.notes ?? ''}</span> },
  ];

  return (
    <div className="mx-auto max-w-[1300px] space-y-5">
      <PageHeader title="After Sales" subtitle="Client care after the sale: welcome calls, check-ins and service requests." actions={<Button variant="gold" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Add follow-up</Button>} />
      <StatRow>
        <StatTile label="Open" value={open} />
        <StatTile label="Overdue" value={overdue} tone={overdue ? 'danger' : 'neutral'} />
        <StatTile label="Due in 7 days" value={dueWeek} />
        <StatTile label="Done" value={all.length - open} tone="success" />
      </StatRow>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <SegmentTabs<Tab> label="Follow-up status" value={tab} onChange={(t) => setFilters({ tab: t })} items={[{ key: 'open', label: 'Open' }, { key: 'overdue', label: 'Overdue' }, { key: 'done', label: 'Done' }, { key: 'all', label: 'All' }]} />
        <div className="flex-1"><FilterBar search={filters.q} onSearchChange={(q) => setFilters({ q })} searchPlaceholder="Search client or policy" onClear={reset} /></div>
      </div>

      {isError ? (
        <ErrorState inline title="Couldn't load after-sales follow-ups" onRetry={() => void refetch()} />
      ) : (
        <DataTable caption="After-sales follow-ups" columns={columns} data={data} rowKey={(r) => r.id} loading={isPending} empty={<EmptyState icon={<HeartHandshake className="h-5 w-5" />} title="Nothing here" action={<Button size="sm" onClick={() => setAdding(true)}>Add follow-up</Button>} />} rowActions={(r) => <Menu label={`Actions for ${r.clientName} follow-up`} items={menuFor(r)} />} />
      )}

      <AddAfterSalesModal open={adding} onClose={() => setAdding(false)} />
      {completing && (
        <QuickFormModal open onClose={() => setCompleting(null)} title="Mark as done" description={`${AFTER_SALES_LABEL[completing.type]} · ${completing.clientName}`} submitLabel="Mark done" fields={[{ name: 'notes', label: 'Notes', type: 'textarea', maxLength: 500, hint: 'Optional', initial: completing.notes }]} onSubmit={(v) => complete.mutateAsync({ id: completing.id, notes: v.notes }).then(() => toast({ kind: 'success', title: 'Marked done' }))} />
      )}
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} title="Delete this follow-up?" tone="danger" confirmLabel="Delete" loading={remove.isPending} consequences={['It is removed from the list. Client and policy records are not affected.']} onConfirm={() => remove.mutate(deleting!.id, { onSuccess: () => { setDeleting(null); toast({ kind: 'info', title: 'Deleted' }); }, onError: (e) => toast({ kind: 'error', title: 'Could not delete', description: userMessage(e) }) })} />
    </div>
  );
}

function AddAfterSalesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const create = useCreateAfterSales();
  const { data: clients = [] } = useClientOptions();
  const [clientId, setClientId] = useState('');
  const [policyId, setPolicyId] = useState('');
  const [type, setType] = useState<AfterSalesType>('check_in');
  const [dueDate, setDueDate] = useState(dayOffset(3));
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { data: policies = [] } = usePolicyOptions(clientId || undefined);

  const close = () => {
    setClientId('');
    setPolicyId('');
    setNotes('');
    setErrors({});
    onClose();
  };

  const save = async () => {
    if (!clientId) return setErrors({ clientId: 'Choose a client' });
    try {
      await create.mutateAsync({ clientId, policyId: policyId || undefined, type, dueDate, notes: notes || undefined });
      toast({ kind: 'success', title: 'Follow-up added' });
      close();
    } catch (e) {
      const fe = toFieldErrors(e);
      if (fe) setErrors(fe);
      else toast({ kind: 'error', title: 'Could not add', description: userMessage(e) });
    }
  };

  return (
    <Modal open={open} onClose={close} title="Add after-sales follow-up" footer={<><Button variant="secondary" onClick={close}>Cancel</Button><Button loading={create.isPending} onClick={() => void save()}>Add</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Client" htmlFor="as-client" required error={errors.clientId}>
            <Select id="as-client" value={clientId} error={errors.clientId} onChange={(e) => { setClientId(e.target.value); setPolicyId(''); }}>
              <option value="">Select a client…</option>
              {clients.filter((c) => c.status !== 'prospect').map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Policy" htmlFor="as-policy" error={errors.policyId} hint="Optional">
          <Select id="as-policy" value={policyId} disabled={!clientId} onChange={(e) => setPolicyId(e.target.value)}>
            <option value="">No specific policy</option>
            {policies.map((p) => <option key={p.id} value={p.id}>{p.policyNumber} · {p.productName}</option>)}
          </Select>
        </Field>
        <Field label="Type" htmlFor="as-type">
          <Select id="as-type" value={type} onChange={(e) => setType(e.target.value as AfterSalesType)}>
            {Object.entries(AFTER_SALES_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label="Due date" htmlFor="as-due" required error={errors.dueDate}>
          <Input id="as-due" type="date" value={dueDate} max={dayOffset(365)} onChange={(e) => setDueDate(e.target.value)} error={errors.dueDate} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Notes" htmlFor="as-notes" error={errors.notes}>
            <Textarea id="as-notes" rows={3} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}
