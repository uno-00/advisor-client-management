// After Sales: client care after the sale, Policy Delivery included. Each follow-up moves through a Status Stage
// (Initial Email → Outstanding Requirement → Pending → Completed) instead of having a due date.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { HeartHandshake, NotebookPen, Plus, Trash2 } from 'lucide-react';
import { DataTable, type Column } from '@/components/data/DataTable';
import { FilterBar } from '@/components/data/FilterBar';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Field, Select, Textarea } from '@/components/ui/FormField';
import { EmptyState } from '@/components/ui/Feedback';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { QuickFormModal } from '@/components/feedback/QuickFormModal';
import { PageHeader, SegmentTabs, StatRow, StatTile } from '@/components/layout/PageParts';
import { useToast } from '@/context/ToastContext';
import { useAfterSales, useClientOptions, useCreateAfterSales, usePolicyOptions, useRemoveAfterSales, useSetAfterSalesStage } from '@/features/modules/hooks';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { userMessage } from '@/services';
import { toFieldErrors } from '@/lib/formErrors';
import { formatDate, timeAgo } from '@/lib/utils';
import type { BadgeTone } from '@/components/ui/Badge';
import type { AfterSalesFilter, AfterSalesRow, AfterSalesStage, AfterSalesType } from '@/types/modules';

const DEFAULTS = { tab: 'open', q: '' };
export const AFTER_SALES_LABEL: Record<AfterSalesType, string> = { welcome_call: 'Welcome call', thank_you: 'Thank-you note', check_in: 'Check-in', policy_delivery: 'Policy Delivery', customer_info_update: 'Customer info update', claim_assistance: 'Claim assistance' };
export const STAGE_LABEL: Record<AfterSalesStage, string> = { initial_email: 'Initial Email', outstanding_requirement: 'Outstanding Requirement', pending: 'Pending', completed: 'Completed' };
const STAGE_TONE: Record<AfterSalesStage, BadgeTone> = { initial_email: 'info', outstanding_requirement: 'warning', pending: 'navy', completed: 'success' };
const STAGES = Object.keys(STAGE_LABEL) as AfterSalesStage[];

export default function AfterSalesPage() {
  const toast = useToast();
  const { filters, setFilters, reset } = useUrlFilters(DEFAULTS);
  const tab = filters.tab as AfterSalesFilter;
  const { data = [], isPending, isError, refetch } = useAfterSales({ stage: tab, q: filters.q });
  const { data: all = [] } = useAfterSales({ stage: 'all' });
  const setStage = useSetAfterSalesStage();
  const remove = useRemoveAfterSales();
  const [adding, setAdding] = useState(false);
  const [editingNotes, setEditingNotes] = useState<AfterSalesRow | null>(null);
  const [deleting, setDeleting] = useState<AfterSalesRow | null>(null);

  const count = (s: AfterSalesStage) => all.filter((a) => a.stage === s).length;
  const open = all.filter((a) => a.stage !== 'completed').length;

  const changeStage = (r: AfterSalesRow, stage: AfterSalesStage) =>
    setStage.mutate(
      { id: r.id, stage },
      {
        onSuccess: () => toast({ kind: stage === 'completed' ? 'success' : 'info', title: `Status: ${STAGE_LABEL[stage]}`, description: `${AFTER_SALES_LABEL[r.type]} · ${r.clientName}` }),
        onError: (e) => toast({ kind: 'error', title: 'Could not change the status', description: userMessage(e) }),
      },
    );

  const menuFor = (r: AfterSalesRow): MenuItem[] => [
    { label: r.notes ? 'Edit notes' : 'Add notes', icon: <NotebookPen className="h-4 w-4" />, onSelect: () => setEditingNotes(r) },
    { label: 'Delete', icon: <Trash2 className="h-4 w-4" />, danger: true, onSelect: () => setDeleting(r) },
  ];

  const stageSelect = (r: AfterSalesRow) => (
    <Select
      aria-label={`Status stage of ${AFTER_SALES_LABEL[r.type]} for ${r.clientName}`}
      value={r.stage}
      disabled={setStage.isPending}
      onChange={(e) => changeStage(r, e.target.value as AfterSalesStage)}
      onClick={(e) => e.stopPropagation()}
      className="h-8 w-auto min-w-[11.5rem] py-0 text-xs"
    >
      {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
    </Select>
  );

  const columns: Column<AfterSalesRow>[] = [
    {
      key: 'insured',
      header: 'Policy Insured',
      cell: (r) => (
        <div className="min-w-0">
          <Link to={`/clients/${r.clientId}`} className="font-medium text-slate-900 hover:underline">{r.clientName}</Link>
          {r.policyNumber && <p className="truncate text-xs text-slate-500"><Link to={`/policies/${r.policyId}`} className="hover:underline">{r.policyNumber}</Link>{r.productName ? ` · ${r.productName}` : ''}</p>}
        </div>
      ),
    },
    { key: 'type', header: 'Type', cell: (r) => <span className="text-sm text-slate-800">{AFTER_SALES_LABEL[r.type]}</span> },
    { key: 'stage', header: 'Status Stage', cell: (r) => stageSelect(r) },
    {
      key: 'updated',
      header: 'Last update',
      hideBelowMd: true,
      cell: (r) => <span className="text-xs text-slate-500">{r.stage === 'completed' && r.completedDate ? `Completed ${formatDate(r.completedDate)}` : r.updatedAt ? timeAgo(r.updatedAt) : '—'}</span>,
    },
    { key: 'notes', header: 'Notes', hideBelowMd: true, cell: (r) => <span className="line-clamp-2 text-xs text-slate-600">{r.notes ?? ''}</span> },
  ];

  return (
    <div className="mx-auto max-w-[1300px] space-y-5">
      <PageHeader
        title="After Sales"
        subtitle="Client care after the sale: policy delivery, welcome calls, check-ins and requests. Move each one through its status stage."
        actions={<Button variant="gold" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Add follow-up</Button>}
      />
      <StatRow>
        <StatTile label="Initial Email" value={count('initial_email')} />
        <StatTile label="Outstanding Requirement" value={count('outstanding_requirement')} tone={count('outstanding_requirement') ? 'warning' : 'neutral'} />
        <StatTile label="Pending" value={count('pending')} />
        <StatTile label="Completed" value={count('completed')} tone="success" />
      </StatRow>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <SegmentTabs<AfterSalesFilter>
          label="Status stage"
          value={tab}
          onChange={(t) => setFilters({ tab: t })}
          items={[{ key: 'open', label: 'Open', count: open }, ...STAGES.map((s) => ({ key: s, label: STAGE_LABEL[s] })), { key: 'all', label: 'All' }]}
        />
        <div className="flex-1"><FilterBar search={filters.q} onSearchChange={(q) => setFilters({ q })} searchPlaceholder="Search insured, policy or notes" onClear={reset} /></div>
      </div>

      {isError ? (
        <ErrorState inline title="Couldn't load after-sales follow-ups" onRetry={() => void refetch()} />
      ) : (
        <DataTable
          caption="After-sales follow-ups"
          columns={columns}
          data={data}
          rowKey={(r) => r.id}
          loading={isPending}
          empty={<EmptyState icon={<HeartHandshake className="h-5 w-5" />} title="Nothing here" description={tab === 'open' ? 'Every follow-up is completed.' : 'Try another tab.'} action={<Button size="sm" onClick={() => setAdding(true)}>Add follow-up</Button>} />}
          mobileCard={(r) => (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium text-slate-900">{r.clientName}</p>
                <StatusBadge tone={STAGE_TONE[r.stage]} label={STAGE_LABEL[r.stage]} />
              </div>
              <p className="text-xs text-slate-500">{AFTER_SALES_LABEL[r.type]}{r.policyNumber ? ` · ${r.policyNumber}` : ''}</p>
              <div className="flex items-center gap-2">{stageSelect(r)}<Menu label={`Actions for ${r.clientName} follow-up`} items={menuFor(r)} align="left" /></div>
            </div>
          )}
          rowActions={(r) => <Menu label={`Actions for ${r.clientName} follow-up`} items={menuFor(r)} />}
        />
      )}

      <AddAfterSalesModal open={adding} onClose={() => setAdding(false)} />
      {editingNotes && (
        <QuickFormModal
          open
          onClose={() => setEditingNotes(null)}
          title="Notes"
          description={`${AFTER_SALES_LABEL[editingNotes.type]} · ${editingNotes.clientName}`}
          submitLabel="Save notes"
          fields={[{ name: 'notes', label: 'Notes', type: 'textarea', maxLength: 500, hint: 'e.g. the requirement still missing, or what was agreed', initial: editingNotes.notes }]}
          onSubmit={(v) => setStage.mutateAsync({ id: editingNotes.id, stage: editingNotes.stage, notes: v.notes ?? '' }).then(() => toast({ kind: 'success', title: 'Notes saved' }))}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete this follow-up?"
        tone="danger"
        confirmLabel="Delete"
        loading={remove.isPending}
        consequences={['It is removed from the list. Client and policy records are not affected.']}
        onConfirm={() => remove.mutate(deleting!.id, { onSuccess: () => { setDeleting(null); toast({ kind: 'info', title: 'Deleted' }); }, onError: (e) => toast({ kind: 'error', title: 'Could not delete', description: userMessage(e) }) })}
      />
    </div>
  );
}

function AddAfterSalesModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const create = useCreateAfterSales();
  const { data: clients = [] } = useClientOptions();
  const [clientId, setClientId] = useState('');
  const [policyId, setPolicyId] = useState('');
  const [type, setType] = useState<AfterSalesType>('policy_delivery');
  const [stage, setStage] = useState<AfterSalesStage>('initial_email');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { data: policies = [] } = usePolicyOptions(clientId || undefined);

  const close = () => {
    setClientId('');
    setPolicyId('');
    setType('policy_delivery');
    setStage('initial_email');
    setNotes('');
    setErrors({});
    onClose();
  };

  const save = async () => {
    if (!clientId) return setErrors({ clientId: 'Choose the policy insured' });
    try {
      await create.mutateAsync({ clientId, policyId: policyId || undefined, type, stage, notes: notes || undefined });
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
          <Field label="Policy Insured" htmlFor="as-client" required error={errors.clientId}>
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
        <Field label="Type" htmlFor="as-type" error={errors.type}>
          <Select id="as-type" value={type} onChange={(e) => setType(e.target.value as AfterSalesType)}>
            {Object.entries(AFTER_SALES_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label="Status Stage" htmlFor="as-stage" error={errors.stage}>
          <Select id="as-stage" value={stage} onChange={(e) => setStage(e.target.value as AfterSalesStage)}>
            {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
          </Select>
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
