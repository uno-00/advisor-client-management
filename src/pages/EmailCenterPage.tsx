import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Check, Clock, FilePlus2, Inbox, Mail, Pencil, PenSquare, Send, Trash2, X } from 'lucide-react';
import { FilterBar } from '@/components/data/FilterBar';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { Drawer } from '@/components/ui/Drawer';
import { Field, Input, Select, Textarea } from '@/components/ui/FormField';
import { EmptyState, Skeleton } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { QuickFormModal } from '@/components/feedback/QuickFormModal';
import { Notice, PageHeader, SegmentTabs, StatRow, StatTile } from '@/components/layout/PageParts';
import { useToast } from '@/context/ToastContext';
import { useApproveDraft, useCancelDraft, useClientOptions, useCompose, useDrafts, useRejectDraft, useRemoveTemplate, useSaveTemplate, useSendDraft, useSettings, useTemplates, useUpdateDraft } from '@/features/modules/hooks';
import { useBulkSelection } from '@/hooks/useBulkSelection';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { useEmailDelivery } from '@/hooks/useSystemStatus';
import { userMessage } from '@/services';
import { toFieldErrors } from '@/lib/formErrors';
import { formatScheduleAt, nowManilaMinute } from '@/lib/manila';
import { TEMPLATE_VARS, renderTemplate, unknownPlaceholders } from '@/lib/templates';
import { cn, timeAgo } from '@/lib/utils';
import { InsertCalendlyLink } from '@/features/email/InsertCalendlyLink';
import type { EmailDraft } from '@/types/domain';
import type { DraftRow, EmailTemplate, TemplateCategory } from '@/types/modules';

type Tab = 'pending_approval' | 'approved' | 'sent' | 'closed' | 'templates';
const DEFAULTS = { tab: 'pending_approval', q: '' };
const STATUS_LABEL: Record<EmailDraft['status'], string> = { pending_approval: 'Awaiting approval', approved: 'Approved', sent: 'Sent', rejected: 'Rejected', cancelled: 'Cancelled' };
const STATUS_TONE: Record<EmailDraft['status'], 'warning' | 'navy' | 'success' | 'neutral' | 'danger'> = { pending_approval: 'warning', approved: 'navy', sent: 'success', rejected: 'danger', cancelled: 'neutral' };
export const CATEGORY_LABEL: Record<TemplateCategory, string> = { birthday: 'Birthday', anniversary: 'Anniversary', premium_reminder: 'Premium reminder', policy_review: 'Policy review', delivery: 'Delivery', after_sales: 'After sales', general: 'General' };

export default function EmailCenterPage() {
  const toast = useToast();
  const delivery = useEmailDelivery();
  const { filters, setFilters, reset } = useUrlFilters(DEFAULTS);
  const tab = filters.tab as Tab;
  const { data: all = [], isPending, isError, refetch } = useDrafts({ status: 'all', q: filters.q });
  const approve = useApproveDraft();
  const selection = useBulkSelection();
  const [composing, setComposing] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const groups = useMemo(() => ({
    pending_approval: all.filter((d) => d.status === 'pending_approval'),
    approved: all.filter((d) => d.status === 'approved'),
    sent: all.filter((d) => d.status === 'sent'),
    closed: all.filter((d) => d.status === 'rejected' || d.status === 'cancelled'),
  }), [all]);
  const rows = tab === 'templates' ? [] : (groups[tab] ?? []);
  const opened = all.find((d) => d.id === openId) ?? null;

  useEffect(() => selection.clear(), [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  const bulkApprove = async () => {
    const ids = selection.ids.filter((id) => groups.pending_approval.some((d) => d.id === id));
    let ok = 0;
    for (const id of ids) {
      try {
        await approve.mutateAsync({ id });
        ok += 1;
      } catch {
        /* reported below */
      }
    }
    selection.clear();
    toast({ kind: ok === ids.length ? 'success' : 'error', title: `${ok} of ${ids.length} approved`, description: 'Approved emails wait in “Approved” until you send them.' });
  };

  // Replies moved to the Messages page; old links still land there.
  if ((filters.tab as string) === 'replies') return <Navigate to="/messages" replace />;

  return (
    <div className="mx-auto max-w-[1200px] space-y-5">
      <PageHeader title="Email Center" subtitle={<>Every email waits for your approval. Clients’ replies are in <Link to="/messages" className="font-medium text-navy-600 hover:underline">Messages</Link>.</>} actions={<Button variant="gold" leftIcon={<PenSquare className="h-4 w-4" />} onClick={() => setComposing(true)}>Compose</Button>} />
      <StatRow>
        <StatTile label="Awaiting your approval" value={groups.pending_approval.length} tone={groups.pending_approval.length ? 'warning' : 'neutral'} />
        <StatTile label="Approved, not sent" value={groups.approved.length} />
        <StatTile label="Sent" value={groups.sent.length} tone="success" />
        <StatTile label="Rejected / cancelled" value={groups.closed.length} />
      </StatRow>
      <Notice>{delivery === 'on' ? 'Approved emails are sent from your email account, and replies come back to you. Nothing is sent without your approval.' : delivery === 'off' ? 'No email service is set up yet, so “Send” only marks an approved email as sent in your records. Nothing is sent without your approval.' : 'Demo mode: “Send” only marks the email as sent. No email actually leaves this computer until the real email service is connected and you approve it.'}</Notice>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <SegmentTabs<Tab>
          label="Email folders"
          value={tab}
          onChange={(t) => setFilters({ tab: t })}
          items={[
            { key: 'pending_approval', label: 'Approvals', count: groups.pending_approval.length },
            { key: 'approved', label: 'Approved', count: groups.approved.length },
            { key: 'sent', label: 'Sent', count: groups.sent.length },
            { key: 'closed', label: 'Rejected & cancelled', count: groups.closed.length },
            { key: 'templates', label: 'Templates' },
          ]}
        />
        {tab !== 'templates' && <div className="flex-1"><FilterBar search={filters.q} onSearchChange={(q) => setFilters({ q })} searchPlaceholder="Search client or subject" onClear={reset} /></div>}
      </div>

      {tab === 'templates' ? (
        <TemplatesPanel />
      ) : isError ? (
        <ErrorState inline title="Couldn't load emails" onRetry={() => void refetch()} />
      ) : isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          {tab === 'pending_approval' && selection.count > 0 && (
            <div role="region" aria-label="Bulk actions" className="flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-sm text-white ring-1 ring-line">
              <span className="font-medium">{selection.count} selected</span>
              <Button size="sm" variant="ghost" className="text-white hover:bg-white/10 hover:text-white" leftIcon={<Check className="h-4 w-4" />} loading={approve.isPending} onClick={() => void bulkApprove()}>Approve selected</Button>
              <Button size="sm" variant="ghost" className="ml-auto text-white hover:bg-white/10 hover:text-white" leftIcon={<X className="h-4 w-4" />} onClick={selection.clear}>Clear</Button>
            </div>
          )}
          <Card>
            {rows.length === 0 ? (
              <div className="py-6"><EmptyState icon={<Inbox className="h-5 w-5" />} title={tab === 'pending_approval' ? 'Nothing waiting for approval' : 'No emails here'} /></div>
            ) : (
              <ul className="divide-y divide-line" aria-label="Emails">
                {rows.map((d) => (
                  <li key={d.id} className="flex items-center gap-3 px-4 py-3">
                    {tab === 'pending_approval' && <Checkbox aria-label={`Select email to ${d.clientName}`} checked={selection.has(d.id)} onChange={() => selection.toggle(d.id)} />}
                    <button className="min-w-0 flex-1 text-left cursor-pointer" onClick={() => setOpenId(d.id)}>
                      <p className="truncate text-sm font-medium text-slate-900">{d.subject}</p>
                      <p className="truncate text-xs text-slate-500">To {d.clientName} &lt;{d.to || 'no email'}&gt; · {d.kind ? CATEGORY_LABEL[d.kind] : 'General'} · {d.source === 'automation' ? 'Prepared automatically' : 'Prepared by you'}</p>
                    </button>
                    {d.scheduledFor && d.status === 'approved' && <Badge tone="navy" icon={<Clock className="h-3 w-3" />}>{formatScheduleAt(d.scheduledFor, false)}</Badge>}
                    <StatusBadge tone={STATUS_TONE[d.status]} label={STATUS_LABEL[d.status]} />
                    <span className="hidden w-24 shrink-0 text-right text-xs text-slate-500 sm:block">{timeAgo(d.sentAt ?? d.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}

      <DraftModal draft={opened} onClose={() => setOpenId(null)} />
      <ComposeDrawer open={composing} onClose={() => setComposing(false)} />
    </div>
  );
}

/* ------------------------------ Draft review ------------------------------ */
function DraftModal({ draft, onClose }: { draft: DraftRow | null; onClose: () => void }) {
  const toast = useToast();
  const delivery = useEmailDelivery();
  const update = useUpdateDraft();
  const approve = useApproveDraft();
  const reject = useRejectDraft();
  const cancel = useCancelDraft();
  const send = useSendDraft();
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [schedule, setSchedule] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (draft) {
      setSubject(draft.subject);
      setBody(draft.body ?? '');
      setSchedule('');
      setError(null);
    }
  }, [draft?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!draft) return null;
  const editable = draft.status === 'pending_approval';
  const dirty = editable && (subject !== draft.subject || body !== (draft.body ?? ''));
  const ok = (title: string, description?: string) => () => { toast({ kind: 'success', title, description }); onClose(); };
  const fail = (e: unknown) => setError(userMessage(e));

  const doApprove = async () => {
    setError(null);
    try {
      if (dirty) await update.mutateAsync({ id: draft.id, subject, body });
      await approve.mutateAsync({ id: draft.id, scheduledFor: schedule || undefined });
      ok('Approved', schedule ? `It will be sent on ${formatScheduleAt(schedule)}.` : 'Send it from the Approved folder when ready.')();
    } catch (e) {
      fail(e);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={editable ? 'Review email' : STATUS_LABEL[draft.status]}
      description={`To ${draft.clientName} <${draft.to || 'no email'}>`}
      footer={
        editable ? (
          <>
            <Button variant="secondary" leftIcon={<X className="h-4 w-4" />} onClick={() => setRejecting(true)}>Reject</Button>
            {dirty && <Button variant="secondary" loading={update.isPending} onClick={() => update.mutate({ id: draft.id, subject, body }, { onSuccess: () => toast({ kind: 'success', title: 'Changes saved' }), onError: fail })}>Save changes</Button>}
            <Button leftIcon={<Check className="h-4 w-4" />} loading={approve.isPending} onClick={() => void doApprove()}>Approve</Button>
          </>
        ) : draft.status === 'approved' ? (
          <>
            <Button variant="secondary" loading={cancel.isPending} onClick={() => cancel.mutate(draft.id, { onSuccess: ok('Email cancelled'), onError: fail })}>Cancel email</Button>
            <Button leftIcon={<Send className="h-4 w-4" />} onClick={() => setConfirmSend(true)}>Send now</Button>
          </>
        ) : (
          <Button variant="secondary" onClick={onClose}>Close</Button>
        )
      }
    >
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <StatusBadge tone={STATUS_TONE[draft.status]} label={STATUS_LABEL[draft.status]} />
          <span>Created {timeAgo(draft.createdAt)}</span>
          {draft.sentAt && <span>· Sent {timeAgo(draft.sentAt)}</span>}
          {draft.scheduledFor && <span>· {draft.status === 'sent' ? 'Was scheduled for' : 'Sends on'} {formatScheduleAt(draft.scheduledFor)}</span>}
          {draft.rejectedReason && <span>· Reason: {draft.rejectedReason}</span>}
          <Link to={`/clients/${draft.clientId}`} className="ml-auto font-medium text-navy-700 hover:underline" onClick={onClose}>Open client</Link>
        </div>
        {editable ? (
          <>
            <Field label="Subject" htmlFor="dr-subject"><Input id="dr-subject" maxLength={150} value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
            <Field label="Message" htmlFor="dr-body"><Textarea id="dr-body" rows={9} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
            <InsertCalendlyLink body={body} onChange={setBody} />
            <Field label="Send on (optional)" htmlFor="dr-schedule" hint="Date and time (Philippine time). After you approve, it is sent automatically at that moment. Leave empty to send it yourself from the Approved folder.">
              <Input id="dr-schedule" type="datetime-local" min={nowManilaMinute()} value={schedule} onChange={(e) => setSchedule(e.target.value)} />
            </Field>
          </>
        ) : (
          <div className="rounded-xl border border-line">
            <p className="border-b border-line px-4 py-2.5 text-sm font-medium text-slate-900">{draft.subject}</p>
            <p className="whitespace-pre-wrap px-4 py-3 text-sm text-slate-700">{draft.body || 'No message body.'}</p>
          </div>
        )}
      </div>
      <QuickFormModal open={rejecting} onClose={() => setRejecting(false)} title="Reject this email" submitLabel="Reject" danger fields={[{ name: 'reason', label: 'Reason', type: 'text', maxLength: 200, hint: 'Optional' }]} onSubmit={(v) => reject.mutateAsync({ id: draft.id, reason: v.reason }).then(ok('Email rejected'))} />
      <ConfirmDialog open={confirmSend} onClose={() => setConfirmSend(false)} title={`Send to ${draft.clientName}?`} confirmLabel="Send" loading={send.isPending} consequences={[`To: ${draft.to}`, delivery === 'on' ? 'The email is sent now and cannot be recalled.' : delivery === 'off' ? 'No email service is set up yet: the email is only marked as sent.' : 'Demo mode: the email is marked as sent; nothing actually leaves this computer.']} onConfirm={() => send.mutate(draft.id, { onSuccess: () => { setConfirmSend(false); ok(delivery === 'on' ? 'Email sent' : 'Marked as sent')(); }, onError: (e) => { setConfirmSend(false); fail(e); } })} />
    </Modal>
  );
}

/* ------------------------------ Compose ------------------------------ */
function ComposeDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const compose = useCompose();
  const { data: clients = [] } = useClientOptions();
  const { data: templates = [] } = useTemplates();
  const { data: settings } = useSettings();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [templateId, setTemplateId] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (open) {
      setSearch('');
      setSelected([]);
      setTemplateId('');
      setSubject('');
      setBody('');
      setScheduledFor('');
      setErrors({});
    }
  }, [open]);

  const withEmail = clients.filter((c) => c.email && !c.archived);
  const matches = withEmail.filter((c) => `${c.fullName} ${c.email}`.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 60);
  const first = withEmail.find((c) => c.id === selected[0]);
  const unknown = unknownPlaceholders(`${subject}\n${body}`);
  const template = templates.find((t) => t.id === templateId);

  const pick = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 50 ? s : [...s, id]));
  const applyTemplate = (id: string) => {
    setTemplateId(id);
    const t = templates.find((x) => x.id === id);
    if (t) {
      setSubject(t.subject);
      setBody(t.body);
    }
  };

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!selected.length) e.clientIds = 'Choose at least one recipient';
    if (!subject.trim()) e.subject = 'Enter a subject';
    if (!body.trim()) e.body = 'Write the message';
    else if (unknown.length) e.body = `Unknown placeholder: ${unknown.map((u) => `{{${u}}}`).join(', ')}`;
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      const drafts = await compose.mutateAsync({ clientIds: selected, subject, body, templateId: templateId || undefined, kind: template?.category, scheduledFor: scheduledFor || undefined });
      toast({ kind: 'success', title: `${drafts.length} ${drafts.length === 1 ? 'draft' : 'drafts'} created`, description: 'They are waiting for your approval in the Approvals folder.' });
      onClose();
    } catch (err) {
      const fe = toFieldErrors(err);
      if (fe) setErrors(fe);
      else toast({ kind: 'error', title: 'Could not create the drafts', description: userMessage(err) });
    }
  };

  const preview = (text: string) => renderTemplate(text, { first_name: first?.fullName.split(' ')[0] ?? 'Maria', advisor_name: settings?.profile.name ?? '' });

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="lg"
      title="Compose email"
      description="Creates one draft per recipient. Nothing is sent until you approve and send it."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={compose.isPending} onClick={() => void submit()}>Create {selected.length > 1 ? `${selected.length} drafts` : 'draft'}</Button></>}
    >
      <div className="space-y-5">
        <fieldset className="space-y-2">
          <legend className="text-[13px] font-medium text-slate-700">Recipients <span className="text-red-500">*</span> <span className="font-normal text-slate-500">({selected.length} of max 50)</span></legend>
          <Input aria-label="Search recipients" placeholder="Search clients with an email" value={search} onChange={(e) => setSearch(e.target.value)} />
          {selected.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {selected.map((id) => {
                const c = withEmail.find((x) => x.id === id);
                return <button key={id} onClick={() => pick(id)} className="inline-flex items-center gap-1 rounded-full bg-navy-50 px-2 py-0.5 text-xs text-navy-700 cursor-pointer" aria-label={`Remove ${c?.fullName}`}>{c?.fullName}<X className="h-3 w-3" /></button>;
              })}
            </div>
          )}
          <ul className="max-h-44 overflow-auto rounded-xl border border-line" aria-label="Client list">
            {matches.map((c) => (
              <li key={c.id}>
                <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-slate-50">
                  <Checkbox checked={selected.includes(c.id)} onChange={() => pick(c.id)} />
                  <span className="text-slate-800">{c.fullName}</span>
                  <span className="truncate text-xs text-slate-500">{c.email}</span>
                </label>
              </li>
            ))}
            {matches.length === 0 && <li className="px-3 py-3 text-sm text-slate-500">No clients found.</li>}
          </ul>
          {errors.clientIds && <p role="alert" className="text-xs text-red-600">{errors.clientIds}</p>}
        </fieldset>

        <Field label="Template" htmlFor="cp-template" hint="Optional — fills the subject and message">
          <Select id="cp-template" value={templateId} onChange={(e) => applyTemplate(e.target.value)}>
            <option value="">No template</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{CATEGORY_LABEL[t.category]} · {t.name}</option>)}
          </Select>
        </Field>
        <Field label="Subject" htmlFor="cp-subject" required error={errors.subject}>
          <Input id="cp-subject" maxLength={150} value={subject} onChange={(e) => setSubject(e.target.value)} error={errors.subject} />
        </Field>
        <Field label="Message" htmlFor="cp-body" required error={errors.body} hint="Placeholders are filled in for each recipient.">
          <Textarea id="cp-body" rows={8} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} error={errors.body} />
        </Field>
        <div className="flex flex-wrap gap-1.5" aria-label="Insert placeholder">
          {TEMPLATE_VARS.map((v) => <button key={v} type="button" className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700 hover:bg-slate-200 cursor-pointer" onClick={() => setBody((b) => `${b}{{${v}}}`)}>{`{{${v}}}`}</button>)}
        </div>
        <InsertCalendlyLink body={body} onChange={setBody} />
        <Field label="Send on (optional)" htmlFor="cp-schedule" hint="Date and time (Philippine time). Saved with the draft; once you approve it, it is sent automatically at that moment.">
          <Input id="cp-schedule" type="datetime-local" min={nowManilaMinute()} value={scheduledFor} onChange={(e) => setScheduledFor(e.target.value)} />
        </Field>
        {(subject || body) && (
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Preview{first ? ` for ${first.fullName}` : ''}</p>
            <div className="rounded-xl border border-line bg-slate-50/60">
              <p className="border-b border-line px-4 py-2 text-sm font-medium text-slate-900">{preview(subject)}</p>
              <p className="whitespace-pre-wrap px-4 py-3 text-sm text-slate-700">{preview(body)}</p>
            </div>
            <p className="mt-1 text-xs text-slate-500">Policy placeholders are filled from each client's next unpaid premium or first active policy.</p>
          </div>
        )}
      </div>
    </Drawer>
  );
}

/* ------------------------------ Templates ------------------------------ */
function TemplatesPanel() {
  const toast = useToast();
  const { data: templates = [], isPending } = useTemplates();
  const remove = useRemoveTemplate();
  const [editing, setEditing] = useState<EmailTemplate | 'new' | null>(null);
  const [deleting, setDeleting] = useState<EmailTemplate | null>(null);

  if (isPending) return <Skeleton className="h-64 w-full" />;
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><Button variant="secondary" leftIcon={<FilePlus2 className="h-4 w-4" />} onClick={() => setEditing('new')}>New template</Button></div>
      <div className="grid gap-3 md:grid-cols-2">
        {templates.map((t) => (
          <Card key={t.id} className="flex flex-col p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium text-slate-900">{t.name}</p>
                <Badge tone="navy" className="mt-1">{CATEGORY_LABEL[t.category]}</Badge>
              </div>
              <div className="flex gap-1">
                <button className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer" aria-label={`Edit ${t.name}`} onClick={() => setEditing(t)}><Pencil className="h-4 w-4" /></button>
                <button className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer" aria-label={`Delete ${t.name}`} onClick={() => setDeleting(t)}><Trash2 className="h-4 w-4" /></button>
              </div>
            </div>
            <p className="mt-3 text-sm font-medium text-slate-700">{t.subject}</p>
            <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-sm text-slate-500">{t.body}</p>
          </Card>
        ))}
      </div>
      {templates.length === 0 && <Card className="py-6"><EmptyState icon={<Mail className="h-5 w-5" />} title="No templates yet" /></Card>}
      <TemplateModal template={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} title={`Delete “${deleting?.name}”?`} tone="danger" confirmLabel="Delete" loading={remove.isPending} consequences={['Emails already drafted from it are not changed.']} onConfirm={() => remove.mutate(deleting!.id, { onSuccess: () => { setDeleting(null); toast({ kind: 'info', title: 'Template deleted' }); } })} />
    </div>
  );
}

function TemplateModal({ template, onClose }: { template: EmailTemplate | 'new' | null; onClose: () => void }) {
  const toast = useToast();
  const save = useSaveTemplate();
  const [name, setName] = useState('');
  const [category, setCategory] = useState<TemplateCategory>('general');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (template) {
      const t = template === 'new' ? null : template;
      setName(t?.name ?? '');
      setCategory(t?.category ?? 'general');
      setSubject(t?.subject ?? '');
      setBody(t?.body ?? '');
      setErrors({});
    }
  }, [template]);

  const submit = async () => {
    try {
      await save.mutateAsync({ id: template === 'new' ? undefined : template?.id, name, category, subject, body });
      toast({ kind: 'success', title: 'Template saved', description: name });
      onClose();
    } catch (e) {
      const fe = toFieldErrors(e);
      if (fe) setErrors(fe);
      else toast({ kind: 'error', title: 'Could not save', description: userMessage(e) });
    }
  };

  return (
    <Modal open={!!template} onClose={onClose} size="lg" title={template === 'new' ? 'New template' : 'Edit template'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => void submit()}>Save template</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor="tp-name" required error={errors.name}><Input id="tp-name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} error={errors.name} /></Field>
        <Field label="Category" htmlFor="tp-category" error={errors.category}>
          <Select id="tp-category" value={category} onChange={(e) => setCategory(e.target.value as TemplateCategory)}>
            {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <div className="sm:col-span-2"><Field label="Subject" htmlFor="tp-subject" required error={errors.subject}><Input id="tp-subject" maxLength={150} value={subject} onChange={(e) => setSubject(e.target.value)} error={errors.subject} /></Field></div>
        <div className="sm:col-span-2">
          <Field label="Message" htmlFor="tp-body" required error={errors.body} hint={`Placeholders: ${TEMPLATE_VARS.map((v) => `{{${v}}}`).join(' ')}`}>
            <Textarea id="tp-body" rows={8} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} error={errors.body} className={cn(unknownPlaceholders(body).length > 0 && 'border-amber-400')} />
          </Field>
          <InsertCalendlyLink body={body} onChange={setBody} className="mt-2" />
        </div>
      </div>
    </Modal>
  );
}
