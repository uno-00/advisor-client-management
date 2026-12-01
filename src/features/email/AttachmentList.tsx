// A client's attachments inside a chat bubble. Clicking a name opens the file straight from the mailbox (it is not
// stored); "Save to documents" keeps a copy in the client's profile (PDF, JPG, PNG or DOCX up to 5 MB).
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FolderPlus, Paperclip } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Field, Select } from '@/components/ui/FormField';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/context/ToastContext';
import { DOC_CATEGORY_LABEL } from '@/features/clients/constants';
import { useSaveAttachment } from '@/features/modules/hooks';
import { api, userMessage } from '@/services';
import type { DocumentCategory } from '@/types/domain';

const SAVABLE = /\.(pdf|jpe?g|png|docx)$/i;

/** A sensible first choice: IDs → Valid ID, receipts → Financial. */
function guessCategory(name: string): DocumentCategory {
  const n = name.toLowerCase();
  if (/\b(id|umid|passport|license|licence|philsys|sss|tin)\b/.test(n.replace(/[_\-.]/g, ' '))) return 'id';
  if (/(receipt|resibo|payment|deposit|proof|bank|statement)/.test(n)) return 'financial';
  if (/(medical|med|lab|exam|clinic)/.test(n)) return 'medical';
  if (/(application|form|sio|ffna)/.test(n)) return 'application';
  return 'other';
}

export function AttachmentList({ names, replyId, clientId }: { names: string[]; replyId?: string; clientId?: string }) {
  const [saving, setSaving] = useState<number | null>(null);
  return (
    <>
      <ul className="mt-2 space-y-1.5" aria-label="Attachments">
        {names.map((name, i) => {
          const url = replyId ? api.email.attachmentUrl(replyId, i) : undefined;
          return (
            <li key={`${i}-${name}`} className="flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 ring-1 ring-line">
              <Paperclip className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden />
              {url ? (
                <a href={url} target="_blank" rel="noopener noreferrer" title={`Open ${name}`} className="min-w-0 flex-1 truncate text-xs font-medium text-navy-600 underline-offset-2 hover:underline">
                  {name}
                </a>
              ) : (
                <span className="min-w-0 flex-1 truncate text-xs text-slate-600" title="Open the email in Gmail to see this file.">{name}</span>
              )}
              {url && clientId && SAVABLE.test(name) && (
                <button className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer" onClick={() => setSaving(i)} aria-label={`Save ${name} to the client's documents`}>
                  <FolderPlus className="h-3.5 w-3.5" /> Save
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {saving !== null && replyId && clientId && <SaveModal replyId={replyId} index={saving} name={names[saving]} clientId={clientId} onClose={() => setSaving(null)} />}
    </>
  );
}

function SaveModal({ replyId, index, name, clientId, onClose }: { replyId: string; index: number; name: string; clientId: string; onClose: () => void }) {
  const toast = useToast();
  const save = useSaveAttachment();
  const [category, setCategory] = useState<DocumentCategory>(() => guessCategory(name));
  const submit = () =>
    save.mutate(
      { replyId, index, category },
      {
        onSuccess: () => {
          toast({ kind: 'success', title: 'Saved to documents', description: `${name} is now in the client's Documents (${DOC_CATEGORY_LABEL[category]}).` });
          onClose();
        },
        onError: (e) => toast({ kind: 'error', title: 'Could not save the file', description: userMessage(e) }),
      },
    );
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Save to client documents"
      description={name}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={save.isPending} onClick={submit}>Save</Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Category" htmlFor="attachment-category">
          <Select id="attachment-category" value={category} onChange={(e) => setCategory(e.target.value as DocumentCategory)}>
            {(Object.keys(DOC_CATEGORY_LABEL) as DocumentCategory[]).map((k) => <option key={k} value={k}>{DOC_CATEGORY_LABEL[k]}</option>)}
          </Select>
        </Field>
        <p className="text-xs text-slate-500">
          A copy is kept in the client's profile, even if the email is later deleted in Gmail.{' '}
          <Link to={`/clients/${clientId}?tab=documents`} className="font-medium text-navy-600 hover:underline" onClick={onClose}>See their documents</Link>
        </p>
      </div>
    </Modal>
  );
}
