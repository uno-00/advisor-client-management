// Client profile → Emails: every email to this client and every reply from them, grouped by conversation (newest
// first), like a chat: you on the right, the client on the left. Opening the tab marks their replies as read
// (in AdvisorDesk only — nothing changes in Gmail).
import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Mail, MessageSquareReply } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { EmptyState, Skeleton } from '@/components/ui/Feedback';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { ChatMessages } from '@/features/email/ChatMessages';
import { ReplyComposer } from '@/features/email/ReplyComposer';
import { useConversations, useLiveReplyCheck, useMarkConversationsRead } from '@/features/modules/hooks';
import { useToast } from '@/context/ToastContext';
import type { ClientDetail } from '@/types/clients';
import type { ConversationThread } from '@/types/modules';

const when = (iso: string) => new Date(iso).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });

function Thread({ thread, client, defaultOpen }: { thread: ConversationThread; client: ClientDetail; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const [replying, setReplying] = useState(false);
  const n = thread.items.length;
  return (
    <Card>
      <button className="flex w-full items-center gap-2 px-4 py-3 text-left cursor-pointer" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {open ? <ChevronDown className="h-4 w-4 text-slate-400" /> : <ChevronRight className="h-4 w-4 text-slate-400" />}
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-900">{thread.subject}</span>
        {thread.unread > 0 && <span className="rounded-full bg-navy-500 px-2 py-0.5 text-xs font-semibold text-white">{thread.unread} new</span>}
        <span className="shrink-0 text-xs text-slate-500">{n} {n === 1 ? 'message' : 'messages'} · {when(thread.lastAt)}</span>
      </button>
      {open && (
        <CardBody className="space-y-4 border-t border-line">
          <ChatMessages items={thread.items} clientName={client.fullName} clientId={client.id} />
          {thread.replyToId ? (
            replying ? (
              <ReplyComposer replyId={thread.replyToId} to={`${client.fullName} <${client.email}>`} subject={thread.subject} onDone={() => setReplying(false)} autoFocus />
            ) : (
              <div className="flex justify-end">
                <Button variant="secondary" leftIcon={<MessageSquareReply className="h-4 w-4" />} onClick={() => setReplying(true)}>Reply</Button>
              </div>
            )
          ) : (
            <p className="text-right text-xs text-slate-500">When {client.firstName} replies, you can answer here.</p>
          )}
        </CardBody>
      )}
    </Card>
  );
}

export function EmailsPanel({ client }: { client: ClientDetail }) {
  const { data, isPending, isError, refetch } = useConversations(client.id);
  const markRead = useMarkConversationsRead();
  const toast = useToast();
  useLiveReplyCheck(true, () => toast({ kind: 'info', title: `New reply from ${client.firstName}`, description: 'The conversation is updated.' }));
  const unread = (data ?? []).reduce((n, t) => n + t.unread, 0);

  // Viewing the conversations marks the client's replies as read (in AdvisorDesk only).
  useEffect(() => {
    if (unread > 0) {
      const t = setTimeout(() => markRead.mutate(client.id), 1500);
      return () => clearTimeout(t);
    }
  }, [unread, client.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isError) return <ErrorState inline title="Couldn't load the emails" onRetry={() => void refetch()} />;
  if (isPending || !data) return <Skeleton className="h-48 w-full" />;
  if (data.length === 0) {
    return (
      <Card>
        <div className="py-6">
          <EmptyState icon={<Mail className="h-5 w-5" />} title="No emails yet" description={`Emails you send ${client.firstName} from AdvisorDesk, and their replies, show up here.`} />
        </div>
      </Card>
    );
  }
  return (
    <div className="space-y-3">
      {data.map((t, i) => <Thread key={t.key} thread={t} client={client} defaultOpen={i === 0 || t.unread > 0} />)}
    </div>
  );
}
