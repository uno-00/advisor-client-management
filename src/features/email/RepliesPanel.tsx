// Email Center → Replies: clients' answers to emails sent from AdvisorDesk, newest first, with a reply box.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquareReply, Paperclip, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState, Skeleton } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { useToast } from '@/context/ToastContext';
import { useCheckReplies, useLiveReplyCheck, useMarkReplyRead, useReplies } from '@/features/modules/hooks';
import { userMessage } from '@/services';
import { cn, timeAgo } from '@/lib/utils';
import type { EmailReplyRow, MailboxStatus } from '@/types/modules';
import { ReplyComposer } from './ReplyComposer';

export function mailboxLine(m?: MailboxStatus): string {
  if (!m) return '';
  if (!m.configured) return 'No email account is connected here, so replies are not read.';
  if (m.error) return `Last check had a problem: ${m.error}`;
  if (!m.checkedAt) return 'Replies are checked every minute.';
  return `Checked ${timeAgo(m.checkedAt)}. New replies appear here within about 20 seconds while this page is open. Only replies to emails sent from AdvisorDesk are shown.`;
}

export function RepliesPanel({ q }: { q: string }) {
  const toast = useToast();
  const { data, isPending, isError, refetch } = useReplies({ q });
  const check = useCheckReplies();
  const markRead = useMarkReplyRead();
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = data?.rows.find((r) => r.id === openId) ?? null;
  useLiveReplyCheck(true, (n) => toast({ kind: 'info', title: n === 1 ? 'New reply' : `${n} new replies`, description: 'It is at the top of the list.' }));

  useEffect(() => {
    if (opened && !opened.read) markRead.mutate(opened.id);
  }, [opened?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const checkNow = () =>
    check.mutate(undefined, {
      onSuccess: (r) => toast(r.error ? { kind: 'error', title: 'Could not check for replies', description: r.error } : { kind: 'success', title: r.saved ? `${r.saved} new ${r.saved === 1 ? 'reply' : 'replies'}` : 'No new replies' }),
      onError: (e) => toast({ kind: 'error', title: 'Could not check for replies', description: userMessage(e) }),
    });

  if (isError) return <ErrorState inline title="Couldn't load replies" onRetry={() => void refetch()} />;
  if (isPending || !data) return <Skeleton className="h-64 w-full" />;

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <p className={cn('flex-1 text-xs', data.mailbox.error ? 'text-amber-700' : 'text-slate-500')}>{mailboxLine(data.mailbox)}</p>
        {data.mailbox.configured && (
          <Button size="sm" variant="secondary" leftIcon={<RefreshCw className="h-4 w-4" />} loading={check.isPending} onClick={checkNow}>Check now</Button>
        )}
      </div>
      <Card>
        {data.rows.length === 0 ? (
          <div className="py-6">
            <EmptyState icon={<MessageSquareReply className="h-5 w-5" />} title="No replies yet" description="When a client answers an email you sent from AdvisorDesk, it shows up here and in their profile." />
          </div>
        ) : (
          <ul className="divide-y divide-line" aria-label="Replies">
            {data.rows.map((r) => (
              <li key={r.id}>
                <button className="flex w-full items-start gap-3 px-4 py-3 text-left cursor-pointer hover:bg-slate-50" onClick={() => setOpenId(r.id)}>
                  <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', r.read ? 'bg-transparent' : 'bg-rose-500')} aria-label={r.read ? undefined : 'New'} />
                  <span className="min-w-0 flex-1">
                    <span className={cn('block truncate text-sm', r.read ? 'text-slate-700' : 'font-semibold text-slate-900')}>{r.clientName ?? r.fromName ?? r.fromEmail} · {r.subject}</span>
                    <span className="block truncate text-xs text-slate-500">{r.body.replace(/\s+/g, ' ')}</span>
                  </span>
                  {r.attachments?.length ? <Paperclip className="mt-1 h-3.5 w-3.5 shrink-0 text-slate-400" aria-label="Has attachments" /> : null}
                  <span className="w-24 shrink-0 text-right text-xs text-slate-500">{timeAgo(r.receivedAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {opened && <ReplyModal reply={opened} onClose={() => setOpenId(null)} />}
    </>
  );
}

export function ReplyModal({ reply: r, onClose }: { reply: EmailReplyRow; onClose: () => void }) {
  const [showQuoted, setShowQuoted] = useState(false);
  const who = r.clientName ?? r.fromName ?? r.fromEmail;
  return (
    <Modal open onClose={onClose} size="lg" title={r.subject} description={`From ${who} <${r.fromEmail}> · ${new Date(r.receivedAt).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' })}`}>
      <div className="space-y-4">
        <div className="rounded-xl border border-line px-4 py-3">
          <p className="whitespace-pre-wrap text-sm text-slate-800">{showQuoted && r.fullBody ? r.fullBody : r.body}</p>
          {r.fullBody && (
            <button className="mt-2 text-xs font-medium text-navy-600 hover:underline cursor-pointer" onClick={() => setShowQuoted((v) => !v)}>
              {showQuoted ? 'Hide the earlier message' : 'Show the earlier message'}
            </button>
          )}
          {r.attachments?.length ? (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
              <Paperclip className="h-3.5 w-3.5" /> {r.attachments.join(', ')} — open the email in Gmail to see attachments.
            </p>
          ) : null}
        </div>
        {r.clientId && (
          <Link to={`/clients/${r.clientId}?tab=emails`} className="inline-block text-sm font-medium text-navy-700 hover:underline" onClick={onClose}>
            See the whole conversation with {who}
          </Link>
        )}
        <ReplyComposer replyId={r.id} to={`${who} <${r.fromEmail}>`} subject={r.subject} onDone={onClose} autoFocus />
      </div>
    </Modal>
  );
}
