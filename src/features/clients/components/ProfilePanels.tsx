import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Cake, FileText, FileUp, Info, Mail, MapPin, Pencil, Phone, Plus, Trash2, UsersRound } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { FileLink } from '@/components/ui/FileLink';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Field, Input, Select, Textarea } from '@/components/ui/FormField';
import { EmptyState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { StatusBadge } from '@/components/data/StatusBadge';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { useToast } from '@/context/ToastContext';
import { applyServerErrors, userMessage, isLiveApi } from '@/services';
import { ACCEPT_ATTR, formatBytes, validateUpload, toUpload } from '@/lib/files';
import { formatPeso } from '@/lib/money';
import { formatPhone } from '@/lib/phone';
import { formatDate, relativeDay, timeAgo } from '@/lib/utils';
import { MODE_LABEL } from '@/lib/premiums';
import { POLICY_STATUS_LABEL } from '@/types/dashboard';
import type { ClientDetail } from '@/types/clients';
import type { DocumentCategory, PolicyStatus } from '@/types/domain';
import { PolicyFormDrawer } from '@/features/policies/components/PolicyFormDrawer';
import { useAddDependent, useAddDocument, useAddNote, useRemoveDependent, useRemoveDocument, useRemoveNote } from '../hooks';
import { CIVIL_LABEL, DOC_CATEGORY_LABEL, RELATIONSHIP_LABEL, SEX_LABEL } from '../constants';
import { dependentSchema, noteSchema, toDependentInput, type DependentFormValues, type NoteValues } from '../schemas';

function DL({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs font-medium text-slate-500">{k}</dt>
          <dd className="mt-0.5 text-sm text-slate-800">{v || <span className="text-slate-400">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ------------------------------ Overview ------------------------------ */
export function OverviewPanel({ client, onEdit }: { client: ClientDetail; onEdit?: () => void }) {
  const addr = client.address;
  const address = [addr?.line1, addr?.city, addr?.province, addr?.zip].filter(Boolean).join(', ');
  const mail = client.mailingAddress;
  const mailing = [mail?.line1, mail?.city, mail?.province, mail?.zip].filter(Boolean).join(', ');
  const openTasks = client.tasks.filter((t) => t.status === 'Pending');
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <Card>
          <CardHeader title="Personal information" action={onEdit && <Button size="sm" variant="ghost" leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={onEdit} aria-label="Edit personal information">Edit</Button>} />
          <CardBody>
            <DL
              rows={[
                ['Full name', [client.firstName, client.middleName, client.lastName, client.suffix].filter(Boolean).join(' ')],
                ['Birth date', client.birthDate ? `${formatDate(client.birthDate)} (age ${client.age})` : ''],
                ['Sex', client.sex ? SEX_LABEL[client.sex] : ''],
                ['Civil status', client.civilStatus ? CIVIL_LABEL[client.civilStatus] : ''],
                ['Client since', client.status === 'prospect' ? 'Not yet a client' : formatDate(client.clientSince)],
                ['Source', client.source],
              ]}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Occupation" action={onEdit && <Button size="sm" variant="ghost" leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={onEdit} aria-label="Edit occupation">Edit</Button>} />
          <CardBody>
            <DL rows={[['Occupation', client.occupation], ['Employer', client.employer]]} />
          </CardBody>
        </Card>
      </div>

      <div className="space-y-4">
        <Card>
          <CardHeader title="Contact" />
          <CardBody className="space-y-3 text-sm">
            <p className="flex items-center gap-2"><Phone className="h-4 w-4 text-slate-400" />{client.phone ? formatPhone(client.phone) : <span className="text-slate-400">No mobile number</span>}</p>
            <p className="flex items-center gap-2 break-all"><Mail className="h-4 w-4 shrink-0 text-slate-400" />{client.email || <span className="text-slate-400">No email</span>}</p>
            <p className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /><span>{address || <span className="text-slate-400">No address</span>}{mailing && <span className="mt-1 block text-slate-500"><span className="text-xs font-medium">Mailing:</span> {mailing}</span>}</span></p>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Coming up" />
          <CardBody className="space-y-3 text-sm">
            {client.nextBirthday ? (
              <p className="flex items-start gap-2"><Cake className="mt-0.5 h-4 w-4 shrink-0 text-gold-500" /><span>Turns {client.turningAge} on {formatDate(client.nextBirthday, { month: 'long', day: 'numeric' })} <span className="text-slate-500">({relativeDay(client.nextBirthday).toLowerCase()})</span></span></p>
            ) : (
              <p className="text-slate-500">Add a birth date to track birthdays.</p>
            )}
            {client.policies.filter((p) => p.nextAnniversary).slice(0, 2).map((p) => (
              <p key={p.id} className="flex items-start gap-2"><FileText className="mt-0.5 h-4 w-4 shrink-0 text-navy-500" /><span>{p.productName} anniversary on {formatDate(p.nextAnniversary!, { month: 'long', day: 'numeric' })}</span></p>
            ))}
            <p className="text-slate-600">{openTasks.length ? `${openTasks.length} open ${openTasks.length === 1 ? 'task' : 'tasks'}` : 'No open tasks'}</p>
          </CardBody>
        </Card>
      </div>

      {openTasks.length > 0 && (
        <Card className="lg:col-span-3">
          <CardHeader title="Open tasks & follow-ups" />
          <CardBody>
            <ul className="divide-y divide-line">
              {openTasks.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="text-slate-800">{t.title}</span>
                  <span className="shrink-0 text-xs text-slate-500">{relativeDay(t.dueDate)}</span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
    </div>
  );
}

/* ------------------------------ Policies ------------------------------ */
const policyTone: Record<PolicyStatus, 'success' | 'warning' | 'danger' | 'neutral'> = { in_force: 'success', reinstated: 'success', pending: 'warning', lapsed: 'danger', surrendered: 'neutral', matured: 'neutral', cancelled: 'neutral', declined: 'neutral' };

export function PoliciesPanel({ client }: { client: ClientDetail }) {
  const [adding, setAdding] = useState(false);
  return (
    <Card>
      <CardHeader
        title="Policies"
        subtitle={client.policies.length ? `${formatPeso(client.annualPremiumCents)} annual premium in force` : undefined}
        action={
          client.status !== 'prospect' && !client.archived ? (
            <Button size="sm" variant="secondary" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>
              Add policy
            </Button>
          ) : undefined
        }
      />
      <CardBody>
        {client.policies.length === 0 ? (
          <EmptyState icon={<FileText className="h-5 w-5" />} title="No policies yet" description="Policies you register for this client will appear here." />
        ) : (
          <ul className="divide-y divide-line">
            {client.policies.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <Link to={`/policies/${p.id}`} className="text-sm font-medium text-navy-700 hover:underline">{p.policyNumber}</Link>
                  <p className="text-xs text-slate-500">{p.productName} · issued {formatDate(p.issueDate)}</p>
                </div>
                <div className="text-right text-sm">
                  <p className="font-semibold tabular-nums text-slate-800">{formatPeso(p.premiumCents)}</p>
                  <p className="text-xs text-slate-500">{MODE_LABEL[p.mode]}</p>
                </div>
                <div className="flex items-center gap-2">
                  {p.overdueCount > 0 && <StatusBadge tone="danger" label={`${p.overdueCount} overdue`} />}
                  <StatusBadge tone={policyTone[p.status]} label={POLICY_STATUS_LABEL[p.status]} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
      <PolicyFormDrawer open={adding} onClose={() => setAdding(false)} ownerId={client.id} onSaved={() => undefined} />
    </Card>
  );
}

/* ------------------------------ Documents ------------------------------ */
export function DocumentsPanel({ client }: { client: ClientDetail }) {
  const add = useAddDocument();
  const remove = useRemoveDocument();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<DocumentCategory>('id');
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<string | null>(null);

  const onPick = async (file?: File) => {
    if (!file) return;
    setError(null);
    const check = validateUpload(file);
    if (!check.ok) {
      setError(check.error!);
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    try {
      await add.mutateAsync({ id: client.id, input: { ...(await toUpload(file, isLiveApi)), category } });
      toast({ kind: 'success', title: 'Document added', description: file.name });
    } catch (e) {
      setError(userMessage(e));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <Card>
      <CardHeader title="Documents" subtitle="PDF, JPG, PNG or DOCX · up to 5 MB each" />
      <CardBody className="space-y-4">
        <div className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {isLiveApi ? 'Files are saved privately on this computer. Click a file name to open it.' : "Demo mode: the file's details are recorded, but the file itself is not stored or uploaded anywhere."}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Category" htmlFor="doc-category">
            <Select id="doc-category" value={category} onChange={(e) => setCategory(e.target.value as DocumentCategory)} className="w-44">
              {Object.entries(DOC_CATEGORY_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </Select>
          </Field>
          <input ref={fileRef} id="doc-file" type="file" accept={ACCEPT_ATTR} className="sr-only" onChange={(e) => void onPick(e.target.files?.[0])} />
          <Button variant="secondary" loading={add.isPending} leftIcon={<FileUp className="h-4 w-4" />} onClick={() => fileRef.current?.click()}>
            Choose file
          </Button>
        </div>
        {error && (
          <p role="alert" className="flex items-center gap-1.5 text-sm text-red-600">
            <AlertCircle className="h-4 w-4" /> {error}
          </p>
        )}
        {client.documents.length === 0 ? (
          <EmptyState icon={<FileText className="h-5 w-5" />} title="No documents" description="Add IDs, applications and other files for this client." />
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {client.documents.map((d) => (
              <li key={d.id} className="flex items-center gap-3 px-4 py-3">
                <FileText className="h-5 w-5 shrink-0 text-slate-400" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-800"><FileLink name={d.name} url={d.fileUrl} /></p>
                  <p className="text-xs text-slate-500">{DOC_CATEGORY_LABEL[d.category]} · {formatBytes(d.sizeBytes)} · added {timeAgo(d.uploadedAt)}</p>
                </div>
                <button onClick={() => setToDelete(d.id)} className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer" aria-label={`Remove ${d.name}`}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
      <ConfirmDialog
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        title="Remove this document?"
        tone="danger"
        confirmLabel="Remove"
        loading={remove.isPending}
        consequences={['The document record is removed from this client.']}
        onConfirm={() => remove.mutate({ id: client.id, documentId: toDelete! }, { onSuccess: () => { setToDelete(null); toast({ kind: 'info', title: 'Document removed' }); } })}
      />
    </Card>
  );
}

/* ------------------------------ Dependents & beneficiaries ------------------------------ */
export function DependentsPanel({ client }: { client: ClientDetail }) {
  const remove = useRemoveDependent();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [toDelete, setToDelete] = useState<string | null>(null);
  const total = client.dependents.filter((d) => d.isBeneficiary).reduce((s, d) => s + d.percent, 0);

  return (
    <Card>
      <CardHeader
        title="Dependents & beneficiaries"
        subtitle={total > 0 ? `Beneficiary shares total ${total}%${total < 100 ? ` — ${100 - total}% unassigned` : ''}` : 'Family members and the people who would receive benefits'}
        action={
          <Button size="sm" variant="secondary" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>
            Add
          </Button>
        }
      />
      <CardBody>
        {client.dependents.length === 0 ? (
          <EmptyState icon={<UsersRound className="h-5 w-5" />} title="No dependents recorded" description="Add a spouse, children or other beneficiaries." action={<Button size="sm" onClick={() => setAdding(true)}>Add dependent</Button>} />
        ) : (
          <>
            {total > 0 && (
              <div className="mb-4" aria-label={`Beneficiary shares ${total}%`}>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div className={total > 100 ? 'h-full bg-red-500' : total === 100 ? 'h-full bg-emerald-500' : 'h-full bg-amber-500'} style={{ width: `${Math.min(total, 100)}%` }} />
                </div>
              </div>
            )}
            <ul className="divide-y divide-line">
              {client.dependents.map((d) => (
                <li key={d.id} className="flex items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-800">{d.name}</p>
                    <p className="text-xs text-slate-500">{RELATIONSHIP_LABEL[d.relationship]}{d.birthDate ? ` · born ${formatDate(d.birthDate)}` : ''}</p>
                  </div>
                  {d.isBeneficiary ? <Badge tone="navy">Beneficiary · {d.percent}%</Badge> : <Badge>Dependent</Badge>}
                  <button onClick={() => setToDelete(d.id)} className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer" aria-label={`Remove ${d.name}`}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardBody>
      <DependentModal clientId={client.id} open={adding} onClose={() => setAdding(false)} />
      <ConfirmDialog
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        title="Remove this person?"
        tone="danger"
        confirmLabel="Remove"
        loading={remove.isPending}
        consequences={['Policies naming them as a beneficiary are not changed automatically — update those separately.']}
        onConfirm={() => remove.mutate({ id: client.id, dependentId: toDelete! }, { onSuccess: () => { setToDelete(null); toast({ kind: 'info', title: 'Removed' }); } })}
      />
    </Card>
  );
}

function DependentModal({ clientId, open, onClose }: { clientId: string; open: boolean; onClose: () => void }) {
  const add = useAddDependent();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<DependentFormValues, unknown, z.output<typeof dependentSchema>>({
    resolver: zodResolver(dependentSchema),
    defaultValues: { name: '', relationship: 'spouse', birthDate: '', isBeneficiary: false, percent: 0 },
  });
  const isBeneficiary = watch('isBeneficiary');

  const close = () => {
    reset();
    setFormError(null);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="Add dependent or beneficiary"
      footer={
        <>
          <Button variant="secondary" onClick={close}>Cancel</Button>
          <Button type="submit" form="dependent-form" loading={isSubmitting}>Add</Button>
        </>
      }
    >
      <form
        id="dependent-form"
        noValidate
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={handleSubmit(async (v) => {
          setFormError(null);
          try {
            await add.mutateAsync({ id: clientId, input: toDependentInput(v) });
            toast({ kind: 'success', title: 'Added', description: v.name });
            close();
          } catch (e) {
            if (!applyServerErrors(e, setError)) setFormError(userMessage(e));
          }
        })}
      >
        {formError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:col-span-2">{formError}</p>}
        <div className="sm:col-span-2">
          <Field label="Full name" htmlFor="dep-name" required error={errors.name?.message}>
            <Input id="dep-name" error={errors.name?.message} {...register('name')} />
          </Field>
        </div>
        <Field label="Relationship" htmlFor="dep-rel" required>
          <Select id="dep-rel" {...register('relationship')}>
            {Object.entries(RELATIONSHIP_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </Select>
        </Field>
        <Field label="Birth date" htmlFor="dep-birth" error={errors.birthDate?.message}>
          <Input id="dep-birth" type="date" error={errors.birthDate?.message} {...register('birthDate')} />
        </Field>
        <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
          <Checkbox {...register('isBeneficiary')} /> Name as a beneficiary
        </label>
        {isBeneficiary && (
          <div className="sm:col-span-2">
            <Field label="Share (%)" htmlFor="dep-percent" required error={errors.percent?.message} hint="All beneficiary shares together can't exceed 100%.">
              <Input id="dep-percent" type="number" min={1} max={100} step={1} error={errors.percent?.message} {...register('percent')} />
            </Field>
          </div>
        )}
      </form>
    </Modal>
  );
}

/* ------------------------------ Notes ------------------------------ */
export function NotesPanel({ client }: { client: ClientDetail }) {
  const add = useAddNote();
  const remove = useRemoveNote();
  const toast = useToast();
  const {
    register,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<NoteValues>({ resolver: zodResolver(noteSchema), defaultValues: { body: '' } });
  const length = watch('body').length;

  return (
    <Card>
      <CardHeader title="Notes" subtitle="Private notes about this client" />
      <CardBody className="space-y-4">
        <form
          noValidate
          className="space-y-2"
          onSubmit={handleSubmit(async (v) => {
            try {
              await add.mutateAsync({ id: client.id, body: v.body });
              reset();
              toast({ kind: 'success', title: 'Note saved' });
            } catch (e) {
              if (!applyServerErrors(e, setError)) toast({ kind: 'error', title: 'Could not save the note', description: userMessage(e) });
            }
          })}
        >
          <Field label="Add a note" htmlFor="note-body" error={errors.body?.message}>
            <Textarea id="note-body" rows={3} placeholder="e.g. Prefers calls after 6 PM. Interested in an education plan." error={errors.body?.message} {...register('body')} />
          </Field>
          <div className="flex items-center justify-between">
            <span className={`text-xs ${length > 2000 ? 'text-red-600' : 'text-slate-400'}`}>{length} / 2000</span>
            <Button type="submit" size="sm" loading={isSubmitting}>Save note</Button>
          </div>
        </form>
        {client.notes.length === 0 ? (
          <EmptyState title="No notes yet" />
        ) : (
          <ul className="space-y-3">
            {client.notes.map((n) => (
              <li key={n.id} className="group rounded-xl border border-line bg-slate-50/60 p-3">
                <p className="whitespace-pre-wrap text-sm text-slate-800">{n.body}</p>
                <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                  <span>{timeAgo(n.createdAt)}</span>
                  <button onClick={() => remove.mutate({ id: client.id, noteId: n.id }, { onSuccess: () => toast({ kind: 'info', title: 'Note deleted' }) })} className="rounded p-1 text-slate-400 hover:text-red-600 cursor-pointer" aria-label="Delete note">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

/* ------------------------------ Activity history ------------------------------ */
export function TimelinePanel({ client }: { client: ClientDetail }) {
  return (
    <Card>
      <CardHeader title="Activity history" subtitle="Everything recorded for this client" />
      <CardBody>
        {client.timeline.length === 0 ? (
          <EmptyState title="No activity yet" description="Notes, updates and payments will appear here." />
        ) : (
          <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-line">
            {client.timeline.map((a) => (
              <li key={a.id} className="relative pl-6">
                <span className="absolute left-0 top-1.5 h-[11px] w-[11px] rounded-full border-2 border-surface bg-navy-400 ring-1 ring-line" />
                <p className="text-sm text-slate-800">{a.message}</p>
                <p className="text-xs text-slate-400">{timeAgo(a.timestamp)}</p>
              </li>
            ))}
          </ol>
        )}
      </CardBody>
    </Card>
  );
}
