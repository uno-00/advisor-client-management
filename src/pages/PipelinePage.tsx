import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { DndContext, KeyboardSensor, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { ArrowRightLeft, GripVertical, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/FormField';
import { Skeleton } from '@/components/ui/Feedback';
import { Menu } from '@/components/ui/Menu';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { QuickFormModal } from '@/components/feedback/QuickFormModal';
import { PageHeader, StatRow, StatTile } from '@/components/layout/PageParts';
import { useToast } from '@/context/ToastContext';
import { useClientOptions, useCreateOpportunity, useMoveOpportunity, usePipeline, useRemoveOpportunity } from '@/features/modules/hooks';
import { userMessage } from '@/services';
import { toFieldErrors } from '@/lib/formErrors';
import { formatPeso, formatPesoCompact, pesosToCents } from '@/lib/money';
import { cn, timeAgo } from '@/lib/utils';
import type { OpportunityStage } from '@/types/domain';
import type { OpportunityRow } from '@/types/modules';

export const STAGES: { key: OpportunityStage; label: string }[] = [
  { key: 'lead', label: 'Lead' },
  { key: 'initial_contact', label: 'Initial contact' },
  { key: 'needs_analysis', label: 'Needs analysis' },
  { key: 'presentation', label: 'Presentation' },
  { key: 'follow_up', label: 'Follow-up' },
  { key: 'application', label: 'Application' },
  { key: 'closed_won', label: 'Closed won' },
  { key: 'closed_lost', label: 'Closed lost' },
];
const label = (s: OpportunityStage) => STAGES.find((x) => x.key === s)!.label;

export default function PipelinePage() {
  const toast = useToast();
  const { data = [], isPending, isError, refetch } = usePipeline();
  const move = useMoveOpportunity();
  const remove = useRemoveOpportunity();
  const [adding, setAdding] = useState(false);
  const [losing, setLosing] = useState<OpportunityRow | null>(null);
  const [deleting, setDeleting] = useState<OpportunityRow | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));

  const byStage = useMemo(() => {
    const m = new Map<OpportunityStage, OpportunityRow[]>(STAGES.map((s) => [s.key, []]));
    data.forEach((o) => m.get(o.stage)!.push(o));
    m.forEach((list) => list.sort((a, b) => b.expectedPremiumCents - a.expectedPremiumCents));
    return m;
  }, [data]);

  const open = data.filter((o) => o.stage !== 'closed_won' && o.stage !== 'closed_lost');
  const weighted = open.reduce((s, o) => s + Math.round((o.expectedPremiumCents * o.probability) / 100), 0);
  const won = byStage.get('closed_won')!.length;
  const lost = byStage.get('closed_lost')!.length;

  const moveTo = (o: OpportunityRow, stage: OpportunityStage) => {
    if (o.stage === stage) return;
    if (stage === 'closed_lost') return setLosing(o);
    move.mutate({ id: o.id, stage }, { onSuccess: () => toast({ kind: 'success', title: `Moved to ${label(stage)}`, description: o.title }), onError: (e) => toast({ kind: 'error', title: 'Could not move', description: userMessage(e) }) });
  };

  const onDragEnd = (e: DragEndEvent) => {
    const o = data.find((x) => x.id === e.active.id);
    const stage = e.over?.id as OpportunityStage | undefined;
    if (o && stage) moveTo(o, stage);
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Sales Pipeline" subtitle="Drag a card to another stage, or use its menu to move it." actions={<Button variant="gold" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Add opportunity</Button>} />
      <StatRow>
        <StatTile label="Open opportunities" value={open.length} />
        <StatTile label="Open pipeline value" value={formatPeso(open.reduce((s, o) => s + o.expectedPremiumCents, 0))} hint="Expected annual premium" />
        <StatTile label="Weighted value" value={formatPeso(weighted)} hint="Value × stage probability" />
        <StatTile label="Win rate" value={won + lost ? `${Math.round((won / (won + lost)) * 100)}%` : '—'} hint={`${won} won · ${lost} lost`} tone="success" />
      </StatRow>

      {isError ? (
        <ErrorState inline title="Couldn't load the pipeline" onRetry={() => void refetch()} />
      ) : isPending ? (
        <div className="flex gap-3 overflow-hidden">{STAGES.slice(0, 5).map((s) => <Skeleton key={s.key} className="h-80 w-64 shrink-0" />)}</div>
      ) : (
        <DndContext sensors={sensors} onDragEnd={onDragEnd}>
          <div className="-mx-4 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0" role="region" aria-label="Pipeline board">
            <div className="flex min-w-max gap-3">
              {STAGES.map((s) => (
                <Column key={s.key} stage={s.key} title={s.label} items={byStage.get(s.key)!} onMove={moveTo} onDelete={setDeleting} />
              ))}
            </div>
          </div>
        </DndContext>
      )}

      <AddOpportunityModal open={adding} onClose={() => setAdding(false)} />
      {losing && (
        <QuickFormModal
          open
          onClose={() => setLosing(null)}
          title="Close as lost"
          description={losing.title}
          submitLabel="Close as lost"
          danger
          fields={[{ name: 'reason', label: 'Why was it lost?', type: 'text', required: true, minLength: 3, maxLength: 200, hint: 'Helps you spot patterns later' }]}
          onSubmit={(v) => move.mutateAsync({ id: losing.id, stage: 'closed_lost', reason: v.reason }).then(() => toast({ kind: 'info', title: 'Closed as lost' }))}
        />
      )}
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} title="Delete this opportunity?" tone="danger" confirmLabel="Delete" loading={remove.isPending} consequences={['It is removed from the pipeline and from reports. The client is not affected.']} onConfirm={() => remove.mutate(deleting!.id, { onSuccess: () => { setDeleting(null); toast({ kind: 'info', title: 'Opportunity deleted' }); } })} />
    </div>
  );
}

function Column({ stage, title, items, onMove, onDelete }: { stage: OpportunityStage; title: string; items: OpportunityRow[]; onMove: (o: OpportunityRow, s: OpportunityStage) => void; onDelete: (o: OpportunityRow) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  const total = items.reduce((s, o) => s + o.expectedPremiumCents, 0);
  return (
    <section ref={setNodeRef} aria-label={`${title}: ${items.length} opportunities`} className={cn('flex w-64 shrink-0 flex-col rounded-2xl border bg-slate-50/80 transition-colors', isOver ? 'border-navy-400 bg-navy-50/60' : 'border-line')}>
      <header className="flex items-center justify-between gap-2 px-3 pt-3 pb-2">
        <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
        <span className="text-xs tabular-nums text-slate-500">{items.length} · {formatPesoCompact(total)}</span>
      </header>
      <ul className="flex min-h-24 flex-1 flex-col gap-2 px-2 pb-3">
        {items.map((o) => <Card key={o.id} o={o} onMove={onMove} onDelete={onDelete} />)}
        {items.length === 0 && <li className="rounded-xl border border-dashed border-line px-3 py-6 text-center text-xs text-slate-400">Drop here</li>}
      </ul>
    </section>
  );
}

function Card({ o, onMove, onDelete }: { o: OpportunityRow; onMove: (o: OpportunityRow, s: OpportunityStage) => void; onDelete: (o: OpportunityRow) => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: o.id });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform) }} className={cn('rounded-xl border border-line bg-surface p-3 shadow-card', isDragging && 'z-10 opacity-80 shadow-pop')}>
      <div className="flex items-start gap-2">
        <button {...listeners} {...attributes} aria-label={`Drag ${o.title}`} className="mt-0.5 cursor-grab rounded p-0.5 text-slate-300 hover:text-slate-500 active:cursor-grabbing">
          <GripVertical className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium leading-snug text-slate-900">{o.title}</p>
          <Link to={`/clients/${o.clientId}`} className="text-xs text-slate-500 hover:underline">{o.clientName}</Link>
        </div>
        <Menu
          label={`Actions for ${o.title}`}
          items={[
            ...STAGES.filter((s) => s.key !== o.stage).map((s) => ({ label: `Move to ${s.label}`, icon: <ArrowRightLeft className="h-4 w-4" />, onSelect: () => onMove(o, s.key) })),
            { label: 'Delete', icon: <Trash2 className="h-4 w-4" />, danger: true, onSelect: () => onDelete(o) },
          ]}
        />
      </div>
      <div className="mt-2 flex items-center justify-between text-xs">
        <span className="font-semibold tabular-nums text-slate-800">{formatPeso(o.expectedPremiumCents)}</span>
        <span className="text-slate-500">{o.probability}% · {timeAgo(`${o.updatedAt}T00:00:00+08:00`)}</span>
      </div>
      {o.lostReason && <p className="mt-1.5 text-xs text-slate-500">Lost: {o.lostReason}</p>}
    </li>
  );
}

function AddOpportunityModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const create = useCreateOpportunity();
  const { data: clients = [] } = useClientOptions();
  const [clientId, setClientId] = useState('');
  const [title, setTitle] = useState('');
  const [premium, setPremium] = useState('');
  const [stage, setStage] = useState<OpportunityStage>('lead');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const close = () => {
    setClientId('');
    setTitle('');
    setPremium('');
    setStage('lead');
    setErrors({});
    onClose();
  };

  const save = async () => {
    const e: Record<string, string> = {};
    if (!clientId) e.clientId = 'Choose a client or prospect';
    if (title.trim().length < 3) e.title = 'Enter a short title';
    const cents = pesosToCents(premium);
    if (cents === null || cents <= 0) e.expectedPremiumCents = 'Enter the expected annual premium';
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      await create.mutateAsync({ clientId, title, expectedPremiumCents: cents!, stage });
      toast({ kind: 'success', title: 'Opportunity added', description: title });
      close();
    } catch (err) {
      const fe = toFieldErrors(err);
      if (fe) setErrors(fe);
      else toast({ kind: 'error', title: 'Could not add', description: userMessage(err) });
    }
  };

  return (
    <Modal open={open} onClose={close} title="Add opportunity" footer={<><Button variant="secondary" onClick={close}>Cancel</Button><Button loading={create.isPending} onClick={() => void save()}>Add</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Client or prospect" htmlFor="op-client" required error={errors.clientId}>
            <Select id="op-client" value={clientId} error={errors.clientId} onChange={(e) => setClientId(e.target.value)}>
              <option value="">Select…</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.fullName}{c.status === 'prospect' ? ' (prospect)' : ''}</option>)}
            </Select>
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Title" htmlFor="op-title" required error={errors.title} hint="e.g. Education plan for 2 kids">
            <Input id="op-title" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} error={errors.title} />
          </Field>
        </div>
        <Field label="Expected annual premium (₱)" htmlFor="op-premium" required error={errors.expectedPremiumCents}>
          <Input id="op-premium" inputMode="decimal" value={premium} onChange={(e) => setPremium(e.target.value)} error={errors.expectedPremiumCents} />
        </Field>
        <Field label="Stage" htmlFor="op-stage">
          <Select id="op-stage" value={stage} onChange={(e) => setStage(e.target.value as OpportunityStage)}>
            {STAGES.filter((s) => s.key !== 'closed_lost').map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </Select>
        </Field>
      </div>
    </Modal>
  );
}
