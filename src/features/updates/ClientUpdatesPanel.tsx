import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ImagePlus, Mail, Megaphone, Pencil, Send, Trash2, X } from 'lucide-react';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { Drawer } from '@/components/ui/Drawer';
import { Field, Input, Select, Textarea } from '@/components/ui/FormField';
import { EmptyState, Skeleton } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { Notice } from '@/components/layout/PageParts';
import { useToast } from '@/context/ToastContext';
import { useClientOptions, useClientUpdates, useRemoveClientUpdate, useSaveClientUpdate, useSendClientUpdate, useSettings } from '@/features/modules/hooks';
import { userMessage } from '@/services';
import { useEmailDelivery } from '@/hooks/useSystemStatus';
import { formatBytes } from '@/lib/files';
import { toFieldErrors } from '@/lib/formErrors';
import { renderTemplate } from '@/lib/templates';
import { timeAgo } from '@/lib/utils';
import { InsertCalendlyLink } from '@/features/email/InsertCalendlyLink';
import type { ClientUpdate, UpdateAudience, UpdateImage } from '@/types/modules';

const IMAGE_TYPES = ['image/jpeg', 'image/png'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const STARTERS = [
  {
    label: 'Fund value update',
    subject: 'Your fund value update',
    body: 'Hi {{first_name}},\n\nHere is the latest update on your fund values. Reply anytime if you would like to go over your policy together.\n\nThank you for your trust,\n{{advisor_name}}',
  },
  {
    label: 'Greeting',
    subject: 'Warm greetings from your advisor',
    body: 'Hi {{first_name}},\n\nWishing you and your family good health and happiness. Thank you for letting me be part of your plans.\n\nWarm regards,\n{{advisor_name}}',
  },
];

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/** Email-style preview of one update, personalised for one recipient. */
function UpdatePreview({ subject, body, image, firstName, advisor }: { subject: string; body: string; image?: UpdateImage; firstName: string; advisor: string }) {
  const vars = { first_name: firstName, advisor_name: advisor };
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      {image && <img src={image.url} alt="" className="max-h-64 w-full object-cover" />}
      <div className="space-y-2 p-4">
        <p className="text-sm font-semibold text-slate-900">{renderTemplate(subject, vars) || 'Subject'}</p>
        <p className="whitespace-pre-wrap text-sm text-slate-700">{renderTemplate(body, vars) || 'Your message appears here.'}</p>
      </div>
    </div>
  );
}

export function ClientUpdatesPanel() {
  const toast = useToast();
  const delivery = useEmailDelivery();
  const { data: updates = [], isPending } = useClientUpdates();
  const { data: settings } = useSettings();
  const remove = useRemoveClientUpdate();
  const send = useSendClientUpdate();
  const [params] = useSearchParams();
  // `?compose=new` opens a new update straight away (e.g. from a link or bookmark).
  const [composing, setComposing] = useState<ClientUpdate | 'new' | null>(() => (params.get('compose') === 'new' ? 'new' : null));
  const [viewing, setViewing] = useState<ClientUpdate | null>(null);
  const [confirmSend, setConfirmSend] = useState<ClientUpdate | null>(null);
  const [deleting, setDeleting] = useState<ClientUpdate | null>(null);

  const doSend = (u: ClientUpdate) =>
    send.mutate(u.id, {
      onSuccess: () => {
        setConfirmSend(null);
        toast({ kind: 'success', title: 'Update sent', description: `“${u.subject}” went to ${u.recipientIds.length} ${u.recipientIds.length === 1 ? 'client' : 'clients'}.` });
      },
      onError: (e) => {
        setConfirmSend(null);
        toast({ kind: 'error', title: 'Could not send', description: userMessage(e) });
      },
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-600">Send one message with a picture to many clients at once: fund value updates, greetings and announcements.</p>
        <Button variant="gold" leftIcon={<Megaphone className="h-4 w-4" />} onClick={() => setComposing('new')}>New update</Button>
      </div>
      <Notice>{delivery === 'on' ? 'Each chosen client gets their own email from your account, with the picture attached. Replies come back to you.' : delivery === 'off' ? 'Your updates and pictures are saved. No email service is set up yet, so “Send” only marks the update as sent.' : 'Demo mode: “Send” marks the update as sent. No email actually leaves this computer until the real email service is connected.'}</Notice>

      {isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : updates.length === 0 ? (
        <Card className="py-6"><EmptyState icon={<Megaphone className="h-5 w-5" />} title="No updates yet" description="Send your first update to clients." action={<Button size="sm" onClick={() => setComposing('new')}>New update</Button>} /></Card>
      ) : (
        <ul className="space-y-3" aria-label="Client updates">
          {updates.map((u) => (
            <li key={u.id}>
              <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
                <div className="flex h-16 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100">
                  {u.image ? <img src={u.image.url} alt="" className="h-full w-full object-cover" /> : <Mail className="h-6 w-6 text-slate-400" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-medium text-slate-900">{u.subject}</p>
                    {u.status === 'sent' ? <StatusBadge tone="success" label="Sent" /> : <StatusBadge tone="warning" label="Draft" />}
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-sm text-slate-500">{renderTemplate(u.body, { first_name: "[client's name]", advisor_name: settings?.profile.name ?? '' }).replace(/\s+/g, ' ')}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {u.status === 'sent' ? `Sent to ${u.recipientIds.length} clients · ${timeAgo(u.sentAt!)}` : `${u.recipientIds.length} recipients selected · created ${timeAgo(u.createdAt)}`}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {u.status === 'draft' ? (
                    <>
                      <Button size="sm" variant="secondary" leftIcon={<Pencil className="h-4 w-4" />} onClick={() => setComposing(u)}>Edit</Button>
                      <Button size="sm" leftIcon={<Send className="h-4 w-4" />} disabled={u.recipientIds.length === 0} onClick={() => setConfirmSend(u)}>Send</Button>
                      <button className="rounded-md p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer" aria-label={`Delete draft ${u.subject}`} onClick={() => setDeleting(u)}><Trash2 className="h-4 w-4" /></button>
                    </>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => setViewing(u)}>View</Button>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <ComposeUpdateDrawer
        update={composing}
        onClose={() => setComposing(null)}
        onReadyToSend={(u) => {
          setComposing(null);
          setConfirmSend(u);
        }}
      />

      <Modal open={!!viewing} onClose={() => setViewing(null)} size="lg" title={viewing?.subject ?? ''} description={viewing ? `Sent to ${viewing.recipientIds.length} clients · ${timeAgo(viewing.sentAt!)}` : undefined} footer={<Button variant="secondary" onClick={() => setViewing(null)}>Close</Button>}>
        {viewing && <UpdatePreview subject={viewing.subject} body={viewing.body} image={viewing.image} firstName="Maria" advisor={settings?.profile.name ?? ''} />}
      </Modal>

      <ConfirmDialog
        open={!!confirmSend}
        onClose={() => setConfirmSend(null)}
        title={`Send to ${confirmSend?.recipientIds.length ?? 0} ${confirmSend?.recipientIds.length === 1 ? 'client' : 'clients'}?`}
        confirmLabel="Send update"
        loading={send.isPending}
        consequences={[`“${confirmSend?.subject ?? ''}”${confirmSend?.image ? ' with a picture' : ''}.`, 'Each client gets their own email with their first name filled in.', delivery === 'on' ? 'The emails are sent now and cannot be recalled.' : delivery === 'off' ? 'No email service is set up yet: the update is only marked as sent.' : 'Demo mode: the update is marked as sent; nothing actually leaves this computer.']}
        onConfirm={() => { if (confirmSend) doSend(confirmSend); }}
      />
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} title="Delete this draft?" tone="danger" confirmLabel="Delete" loading={remove.isPending} consequences={['The draft is removed. Nothing was sent.']} onConfirm={() => remove.mutate(deleting!.id, { onSuccess: () => { setDeleting(null); toast({ kind: 'info', title: 'Draft deleted' }); } })} />
    </div>
  );
}

function ComposeUpdateDrawer({ update, onClose, onReadyToSend }: { update: ClientUpdate | 'new' | null; onClose: () => void; onReadyToSend: (u: ClientUpdate) => void }) {
  const toast = useToast();
  const save = useSaveClientUpdate();
  const { data: clients = [] } = useClientOptions();
  const { data: settings } = useSettings();
  const fileRef = useRef<HTMLInputElement>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [image, setImage] = useState<UpdateImage | undefined>();
  const [audience, setAudience] = useState<UpdateAudience>('clients');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const open = update !== null;
  const existing = update && update !== 'new' ? update : undefined;

  useEffect(() => {
    if (!open) return;
    setSubject(existing?.subject ?? '');
    setBody(existing?.body ?? '');
    setImage(existing?.image);
    setSelected(new Set(existing?.recipientIds ?? []));
    setAudience('clients');
    setSearch('');
    setErrors({});
  }, [open, existing]);

  // Only people with an email address can receive an update.
  const reachable = useMemo(() => clients.filter((c) => !c.archived && c.email), [clients]);
  const inAudience = useMemo(() => reachable.filter((c) => (audience === 'everyone' ? true : audience === 'prospects' ? c.status === 'prospect' : c.status !== 'prospect')), [reachable, audience]);
  const shown = useMemo(() => inAudience.filter((c) => `${c.fullName} ${c.email}`.toLowerCase().includes(search.trim().toLowerCase())), [inAudience, search]);
  const allShownSelected = shown.length > 0 && shown.every((c) => selected.has(c.id));
  const someShownSelected = shown.some((c) => selected.has(c.id));
  const firstName = reachable.find((c) => selected.has(c.id))?.fullName.split(' ')[0] ?? 'Maria';

  const toggleAll = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      shown.forEach((c) => (allShownSelected ? next.delete(c.id) : next.add(c.id)));
      return next;
    });
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const onPick = async (file?: File) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) return setErrors((e) => ({ ...e, image: 'Use a JPG or PNG picture.' }));
    if (file.size > MAX_IMAGE_BYTES) return setErrors((e) => ({ ...e, image: `The picture is ${formatBytes(file.size)}. The limit is 5 MB.` }));
    try {
      setImage({ name: file.name, sizeBytes: file.size, mimeType: file.type, url: await readAsDataUrl(file) });
      setErrors(({ image: _drop, ...rest }) => rest);
    } catch {
      setErrors((e) => ({ ...e, image: 'The picture could not be read. Try another file.' }));
    }
  };

  const persist = async (thenSend: boolean) => {
    const e: Record<string, string> = {};
    if (!subject.trim()) e.subject = 'Enter a subject';
    if (!body.trim()) e.body = 'Write the message';
    if (thenSend && selected.size === 0) e.recipientIds = 'Choose at least one client';
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      const saved = await save.mutateAsync({ id: existing?.id, subject, body, image, recipientIds: [...selected] });
      if (thenSend) onReadyToSend(saved);
      else {
        toast({ kind: 'success', title: 'Draft saved', description: 'Send it whenever you are ready.' });
        onClose();
      }
    } catch (err) {
      const fe = toFieldErrors(err);
      if (fe) setErrors(fe);
      else toast({ kind: 'error', title: 'Could not save', description: userMessage(err) });
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="lg"
      title={existing ? 'Edit update' : 'New update to clients'}
      description="One picture and message, emailed to every client you choose."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="secondary" loading={save.isPending} onClick={() => void persist(false)}>Save draft</Button>
          <Button leftIcon={<Send className="h-4 w-4" />} loading={save.isPending} onClick={() => void persist(true)}>
            Send to {selected.size} {selected.size === 1 ? 'client' : 'clients'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {!existing && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-slate-500">Start from:</span>
            {STARTERS.map((s) => (
              <button key={s.label} type="button" className="rounded-full border border-line px-3 py-1 text-slate-700 hover:bg-slate-100 cursor-pointer" onClick={() => { setSubject(s.subject); setBody(s.body); }}>
                {s.label}
              </button>
            ))}
          </div>
        )}

        <Field label="Picture" htmlFor="cu-image" error={errors.image} hint="Optional. JPG or PNG, up to 5 MB, e.g. a fund value chart or a greeting card.">
          {image ? (
            <div className="relative overflow-hidden rounded-xl border border-line">
              <img src={image.url} alt="Chosen picture" className="max-h-56 w-full object-cover" />
              <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-slate-500">
                <span className="truncate">{image.name} · {formatBytes(image.sizeBytes)}</span>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()}>Change</Button>
                  <Button size="sm" variant="ghost" leftIcon={<X className="h-3.5 w-3.5" />} onClick={() => setImage(undefined)}>Remove</Button>
                </div>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => fileRef.current?.click()} className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line px-4 py-8 text-sm text-slate-500 hover:border-slate-300 hover:bg-slate-50 cursor-pointer">
              <ImagePlus className="h-6 w-6" />
              Upload a picture
            </button>
          )}
          <input ref={fileRef} id="cu-image" type="file" accept="image/jpeg,image/png" className="sr-only" aria-label="Upload a picture" onChange={(e) => void onPick(e.target.files?.[0])} />
        </Field>

        <Field label="Subject" htmlFor="cu-subject" required error={errors.subject}>
          <Input id="cu-subject" maxLength={150} value={subject} onChange={(e) => setSubject(e.target.value)} error={errors.subject} />
        </Field>
        <Field label="Message" htmlFor="cu-body" required error={errors.body} hint="{{first_name}} becomes each client's first name; {{advisor_name}} is your name.">
          <Textarea id="cu-body" rows={7} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} error={errors.body} />
        </Field>
        <InsertCalendlyLink body={body} onChange={setBody} />

        <fieldset className="space-y-2">
          <legend className="text-[13px] font-medium text-slate-700">
            Send to <span className="text-red-500">*</span> <span className="font-normal text-slate-500">({selected.size} selected)</span>
          </legend>
          <div className="flex flex-wrap gap-2">
            <Select aria-label="Who" className="w-auto" value={audience} onChange={(e) => setAudience(e.target.value as UpdateAudience)}>
              <option value="clients">Clients</option>
              <option value="prospects">Prospects</option>
              <option value="everyone">Clients and prospects</option>
            </Select>
            <Input aria-label="Search recipients" placeholder="Search name or email" className="min-w-0 flex-1" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="rounded-xl border border-line">
            <label className="flex cursor-pointer items-center gap-2 border-b border-line bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800">
              <Checkbox checked={allShownSelected} indeterminate={!allShownSelected && someShownSelected} onChange={toggleAll} />
              Select all ({shown.length})
            </label>
            <ul className="max-h-56 overflow-auto" aria-label="Recipients">
              {shown.map((c) => (
                <li key={c.id}>
                  <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-slate-50">
                    <Checkbox checked={selected.has(c.id)} onChange={() => toggle(c.id)} />
                    <span className="text-slate-800">{c.fullName}</span>
                    <span className="truncate text-xs text-slate-500">{c.email}</span>
                  </label>
                </li>
              ))}
              {shown.length === 0 && <li className="px-3 py-3 text-sm text-slate-500">No one matches.</li>}
            </ul>
          </div>
          {errors.recipientIds && <p role="alert" className="text-xs text-red-600">{errors.recipientIds}</p>}
          <p className="text-xs text-slate-500">Only people with an email address are listed.</p>
        </fieldset>

        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Preview{selected.size ? ` for ${firstName}` : ''}</p>
          <UpdatePreview subject={subject} body={body} image={image} firstName={firstName} advisor={settings?.profile.name ?? ''} />
        </div>
      </div>
    </Drawer>
  );
}

