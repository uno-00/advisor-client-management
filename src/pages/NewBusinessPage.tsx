import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, Check, Plus, XCircle } from 'lucide-react';
import { DataTable, type Column } from '@/components/data/DataTable';
import { FilterBar } from '@/components/data/FilterBar';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Drawer } from '@/components/ui/Drawer';
import { Field, Input, Select, Textarea } from '@/components/ui/FormField';
import { EmptyState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { Notice, PageHeader, SegmentTabs, StatRow, StatTile } from '@/components/layout/PageParts';
import { useToast } from '@/context/ToastContext';
import { PRODUCT_LABEL } from '@/features/policies/constants';
import { useClientOptions, useCreateNewBusiness, useNewBusiness, useSetMedicalRequired, useSetNewBusinessStage, useToggleRequirement } from '@/features/modules/hooks';
import { Switch } from '@/components/ui/Switch';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { userMessage } from '@/services';
import { toFieldErrors } from '@/lib/formErrors';
import { formatPeso, pesosToCents } from '@/lib/money';
import { formatDate } from '@/lib/utils';
import type { ProductType } from '@/types/domain';
import type { NewBusinessRow, NewBusinessStage } from '@/types/modules';

type Tab = NewBusinessStage | 'all' | 'open';
const DEFAULTS = { tab: 'open', q: '' };
export const NB_STAGE_LABEL: Record<NewBusinessStage, string> = { submitted: 'Submitted', requirements: 'Requirements', underwriting: 'Underwriting', approved: 'Approved', issued: 'Issued', declined: 'Declined' };
const NB_TONE: Record<NewBusinessStage, 'navy' | 'warning' | 'info' | 'success' | 'neutral' | 'danger'> = { submitted: 'navy', requirements: 'warning', underwriting: 'info', approved: 'success', issued: 'success', declined: 'danger' };
const NEXT: Partial<Record<NewBusinessStage, NewBusinessStage>> = { submitted: 'requirements', requirements: 'underwriting', underwriting: 'approved', approved: 'issued' };

export default function NewBusinessPage() {
  const { filters, setFilters, reset } = useUrlFilters(DEFAULTS);
  const tab = filters.tab as Tab;
  const { data: all = [], isPending, isError, refetch } = useNewBusiness({ stage: 'all', q: filters.q });
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const isOpen = (n: NewBusinessRow) => n.stage !== 'issued' && n.stage !== 'declined';
  const rows = all.filter((n) => tab === 'all' || (tab === 'open' ? isOpen(n) : n.stage === tab));
  const openCases = all.filter(isOpen);
  const pendingApe = openCases.reduce((s, n) => s + n.apeCents, 0);
  const missing = openCases.filter((n) => n.receivedCount < n.neededCount).length;
  const selected = all.find((n) => n.id === openId) ?? null;

  const columns: Column<NewBusinessRow>[] = [
    {
      key: 'client',
      header: 'Applicant',
      cell: (r) => (
        <div className="min-w-0">
          <button className="font-medium text-slate-900 hover:underline cursor-pointer" onClick={(e) => { e.stopPropagation(); setOpenId(r.id); }}>{r.clientName}</button>
          <p className="truncate text-xs text-slate-500">{r.productName} · {PRODUCT_LABEL[r.productType]}</p>
        </div>
      ),
    },
    { key: 'ape', header: 'Annual premium', className: 'text-right', cell: (r) => <span className="tabular-nums">{formatPeso(r.apeCents)}</span> },
    { key: 'stage', header: 'Stage', cell: (r) => <StatusBadge tone={NB_TONE[r.stage]} label={NB_STAGE_LABEL[r.stage]} /> },
    {
      key: 'req',
      header: 'Requirements',
      cell: (r) => (
        <div className="w-28" aria-label={`${r.receivedCount} of ${r.neededCount} needed requirements received`}>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={`h-full ${r.receivedCount === r.neededCount ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${r.neededCount ? (r.receivedCount / r.neededCount) * 100 : 100}%` }} /></div>
          <p className="mt-1 text-xs text-slate-500">{r.receivedCount} of {r.neededCount}</p>
        </div>
      ),
    },
    { key: 'submitted', header: 'Submitted', hideBelowMd: true, cell: (r) => <div className="text-xs text-slate-600"><p>{formatDate(r.submittedDate)}</p>{r.daysOpen > 0 && <p className="text-slate-400">{r.daysOpen} days open</p>}</div> },
  ];

  return (
    <div className="mx-auto max-w-[1300px] space-y-5">
      <PageHeader title="New Business" subtitle="Applications from submission to issue, with their requirements." actions={<Button variant="gold" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>New application</Button>} />
      <StatRow>
        <StatTile label="Open applications" value={openCases.length} />
        <StatTile label="Pending annual premium" value={formatPeso(pendingApe)} />
        <StatTile label="Missing requirements" value={missing} tone={missing ? 'warning' : 'neutral'} />
        <StatTile label="Issued" value={all.filter((n) => n.stage === 'issued').length} tone="success" />
      </StatRow>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <SegmentTabs<Tab> label="Application stage" value={tab} onChange={(t) => setFilters({ tab: t })} items={[{ key: 'open', label: 'Open' }, ...(['submitted', 'requirements', 'underwriting', 'approved', 'issued', 'declined'] as NewBusinessStage[]).map((k) => ({ key: k as Tab, label: NB_STAGE_LABEL[k], count: all.filter((n) => n.stage === k).length })), { key: 'all', label: 'All' }]} />
        <div className="flex-1"><FilterBar search={filters.q} onSearchChange={(q) => setFilters({ q })} searchPlaceholder="Search applicant or product" onClear={reset} /></div>
      </div>

      {isError ? (
        <ErrorState inline title="Couldn't load applications" onRetry={() => void refetch()} />
      ) : (
        <DataTable caption="New business applications" columns={columns} data={rows} rowKey={(r) => r.id} loading={isPending} onRowClick={(r) => setOpenId(r.id)} empty={<EmptyState icon={<Briefcase className="h-5 w-5" />} title="No applications here" action={<Button size="sm" onClick={() => setAdding(true)}>New application</Button>} />} />
      )}

      <ApplicationDrawer row={selected} onClose={() => setOpenId(null)} />
      <NewApplicationModal open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

function ApplicationDrawer({ row, onClose }: { row: NewBusinessRow | null; onClose: () => void }) {
  const toast = useToast();
  const toggle = useToggleRequirement();
  const setMedical = useSetMedicalRequired();
  const setStage = useSetNewBusinessStage();
  const [declining, setDeclining] = useState(false);
  if (!row) return null;
  const closed = row.stage === 'issued' || row.stage === 'declined';
  const next = NEXT[row.stage];
  const allReceived = row.receivedCount === row.neededCount;
  const medical = row.requirements.find((r) => r.key === 'medical');
  const blocked = next === 'approved' && !allReceived;
  const move = (stage: NewBusinessStage) => setStage.mutate({ id: row.id, stage }, { onSuccess: () => toast({ kind: 'success', title: `Moved to ${NB_STAGE_LABEL[stage]}` }), onError: (e) => toast({ kind: 'error', title: 'Could not change the stage', description: userMessage(e) }) });

  return (
    <Drawer open onClose={onClose} title={row.clientName} description={`${row.productName} · ${formatPeso(row.apeCents)} a year`} footer={
      closed ? (
        row.stage === 'declined' ? <Button variant="secondary" onClick={() => move('submitted')}>Reopen as submitted</Button> : <Link to={`/clients/${row.clientId}?tab=policies`}><Button>Register the policy</Button></Link>
      ) : (
        <>
          <Button variant="secondary" leftIcon={<XCircle className="h-4 w-4" />} onClick={() => setDeclining(true)}>Declined</Button>
          {next && <Button disabled={blocked} loading={setStage.isPending} onClick={() => move(next)}>Move to {NB_STAGE_LABEL[next]}</Button>}
        </>
      )
    }>
      <div className="space-y-5">
        <div className="flex items-center gap-2">
          <StatusBadge tone={NB_TONE[row.stage]} label={NB_STAGE_LABEL[row.stage]} />
          <span className="text-sm text-slate-500">Submitted {formatDate(row.submittedDate)}</span>
        </div>
        {blocked && <Notice tone="warning">Every needed requirement must be received before the application can be approved.</Notice>}
        {row.stage === 'issued' && <Notice>Issued. Register the policy on the client's profile so premiums and anniversaries are tracked.</Notice>}
        <fieldset>
          <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Requirements</legend>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {row.requirements.map((r) =>
              r.required ? (
                <li key={r.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm">
                    <Checkbox checked={r.received} disabled={closed || toggle.isPending} onChange={() => toggle.mutate({ id: row.id, requirementId: r.id }, { onError: (e) => toast({ kind: 'error', title: 'Could not update', description: userMessage(e) }) })} />
                    <span className={r.received ? 'text-slate-500 line-through' : 'text-slate-800'}>{r.label}</span>
                    {r.received && <Check className="ml-auto h-4 w-4 text-emerald-600" aria-label="Received" />}
                  </label>
                </li>
              ) : (
                <li key={r.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                  <span className="h-4 w-4 shrink-0 rounded border border-dashed border-slate-300" aria-hidden />
                  <span className="text-slate-500">{r.label}</span>
                  <Badge className="ml-auto">Not needed</Badge>
                </li>
              ),
            )}
          </ul>
        </fieldset>
        {medical && (
          <div className="flex items-start gap-3 rounded-xl border border-line px-3 py-3">
            <Switch
              id="nb-medical"
              checked={medical.required}
              disabled={closed || setMedical.isPending}
              label="Needs a medical exam"
              onChange={(v) => setMedical.mutate({ id: row.id, required: v }, { onError: (e) => toast({ kind: 'error', title: 'Could not update', description: userMessage(e) }) })}
            />
            <div className="text-sm">
              <p className="font-medium text-slate-800">Needs a medical exam</p>
              <p className="text-slate-500">{medical.required ? 'Required: the client has a health condition or the insurer asked for it.' : 'Off: the client is healthy, so no medical exam results are needed.'}</p>
            </div>
          </div>
        )}
        {row.notes && <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">{row.notes}</p>}
        <p className="text-sm"><Link to={`/clients/${row.clientId}`} className="font-medium text-navy-700 hover:underline">Open {row.clientName}'s profile</Link></p>
      </div>
      <ConfirmDialog open={declining} onClose={() => setDeclining(false)} title="Mark this application as declined?" tone="danger" confirmLabel="Mark declined" consequences={['It moves to the Declined list. You can reopen it later.']} onConfirm={() => { move('declined'); setDeclining(false); }} />
    </Drawer>
  );
}

function NewApplicationModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const create = useCreateNewBusiness();
  const { data: clients = [] } = useClientOptions();
  const [clientId, setClientId] = useState('');
  const [productName, setProductName] = useState('');
  const [productType, setProductType] = useState<ProductType>('life');
  const [ape, setApe] = useState('');
  const [notes, setNotes] = useState('');
  const [medicalExam, setMedicalExam] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const close = () => {
    setMedicalExam(false);
    setClientId('');
    setProductName('');
    setApe('');
    setNotes('');
    setErrors({});
    onClose();
  };

  const save = async () => {
    const e: Record<string, string> = {};
    if (!clientId) e.clientId = 'Choose the applicant';
    if (productName.trim().length < 2) e.productName = 'Enter the product name';
    const cents = pesosToCents(ape);
    if (cents === null || cents <= 0) e.apeCents = 'Enter the annual premium, e.g. 36,000';
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      await create.mutateAsync({ clientId, productName, productType, apeCents: cents!, notes: notes || undefined, medicalExamRequired: medicalExam });
      toast({ kind: 'success', title: 'Application added' });
      close();
    } catch (err) {
      const fe = toFieldErrors(err);
      if (fe) setErrors(fe);
      else toast({ kind: 'error', title: 'Could not add', description: userMessage(err) });
    }
  };

  return (
    <Modal open={open} onClose={close} title="New application" footer={<><Button variant="secondary" onClick={close}>Cancel</Button><Button loading={create.isPending} onClick={() => void save()}>Add application</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Applicant" htmlFor="nb-client" required error={errors.clientId}>
            <Select id="nb-client" value={clientId} error={errors.clientId} onChange={(e) => setClientId(e.target.value)}>
              <option value="">Select a client or prospect…</option>
              {clients.filter((c) => c.status !== 'inactive').map((c) => <option key={c.id} value={c.id}>{c.fullName}{c.status === 'prospect' ? ' (prospect)' : ''}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Product name" htmlFor="nb-product" required error={errors.productName}>
          <Input id="nb-product" value={productName} onChange={(e) => setProductName(e.target.value)} error={errors.productName} />
        </Field>
        <Field label="Product type" htmlFor="nb-type">
          <Select id="nb-type" value={productType} onChange={(e) => setProductType(e.target.value as ProductType)}>
            {Object.entries(PRODUCT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label="Annual premium (₱)" htmlFor="nb-ape" required error={errors.apeCents}>
          <Input id="nb-ape" inputMode="decimal" value={ape} onChange={(e) => setApe(e.target.value)} error={errors.apeCents} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Notes" htmlFor="nb-notes" error={errors.notes}>
            <Textarea id="nb-notes" rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </div>
        <label className="flex items-start gap-2 text-sm text-slate-700 sm:col-span-2">
          <Checkbox className="mt-0.5" checked={medicalExam} onChange={(e) => setMedicalExam(e.target.checked)} />
          <span>
            Needs a medical exam
            <span className="block text-xs text-slate-500">Only if the client has a health condition or the insurer asks. Leave off for a healthy client.</span>
          </span>
        </label>
      </div>
    </Modal>
  );
}
