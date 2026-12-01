// Client profile → Emails: every email to this client and every reply from them, grouped by conversation (newest
// first), like a chat: you on the right, the client on the left. Opening the tab marks their replies as read
// (in AdvisorDesk only — nothing changes in Gmail).
import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Mail, MessageSquareReply } from 'lucide-react';
import advisorPhoto from '@/assets/advisor-avatar.jpg';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { EmptyState, Skeleton } from '@/components/ui/Feedback';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { AttachmentList } from '@/features/email/AttachmentList';
import { ReplyComposer } from '@/features/email/ReplyComposer';
import { useConversations, useLiveReplyCheck, useMarkConversationsRead } from '@/features/modules/hooks';
import { useToast } from '@/context/ToastContext';
import { formatScheduleAt } from '@/lib/manila';
import { cn } from '@/lib/utils';
import type { ClientDetail } from '@/types/clients';
import type { ConversationItem, ConversationThread } from '@/types/modules';

const when = (iso: string) => new Date(iso).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });

const OUT_STATUS: Record<NonNullable<ConversationItem['status']>, string> = {
  sent: 'Sent',
  approved: 'Approved',
  pending_approval: 'Waiting for your approval',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
const dayLabel = (iso: string) => {
  const k = dayKey(iso);
  const today = dayKey(new Date().toISOString());
  const yesterday = dayKey(new Date(Date.now() - 86_400_000).toISOString());
  return k === today ? 'Today' : k === yesterday ? 'Yesterday' : new Date(iso).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'Asia/Manila' });
};

function Bubble({ item, clientName, clientId }: { item: ConversationItem; clientName: string; clientId?: string }) {
  const [full, setFull] = useState(false);
  const [quoted, setQuoted] = useState(false);
  const mine = item.direction === 'out';
  const long = item.body.length > 600;
  const text = full || !long ? item.body : `${item.body.slice(0, 600)}…`;
  const status = mine && item.status ? (item.status === 'approved' && item.scheduledFor ? `Scheduled for ${formatScheduleAt(item.scheduledFor, false)}` : OUT_STATUS[item.status]) : null;
  const name = mine ? 'You' : (item.fromName ?? clientName);
  return (
    <div className={cn('flex items-end gap-2.5', mine && 'flex-row-reverse')}>
      {mine ? <Avatar name="You" src={advisorPhoto} size="sm" /> : <Avatar name={clientName} size="sm" />}
      <div className={cn('flex max-w-[80%] flex-col', mine ? 'items-end' : 'items-start')}>
        <div
          className={cn(
            'rounded-2xl px-4 py-2.5 text-sm leading-relaxed text-slate-900 shadow-sm',
            mine ? 'rounded-br-md bg-navy-500/15 ring-1 ring-navy-500/25' : 'rounded-bl-md bg-slate-100 ring-1 ring-line',
          )}
        >
          <p className="whitespace-pre-wrap break-words">{text}</p>
          {long && (
            <button className="mt-1 text-xs text-slate-500 underline-offset-2 hover:text-slate-800 hover:underline cursor-pointer" onClick={() => setFull((v) => !v)}>
              {full ? 'Show less' : 'Show all'}
            </button>
          )}
          {item.attachments?.length ? <AttachmentList names={item.attachments} replyId={item.replyId} clientId={clientId} /> : null}
          {item.fullBody && (
            <>
              <button className="mt-1.5 flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer" onClick={() => setQuoted((v) => !v)} aria-expanded={quoted}>
                <ChevronDown className={cn('h-3 w-3 transition-transform', quoted && 'rotate-180')} /> {quoted ? 'Hide' : 'Show'} the earlier message
              </button>
              {quoted && <p className="mt-1.5 whitespace-pre-wrap border-l-2 border-line pl-2.5 text-xs text-slate-500">{item.fullBody.slice(item.body.length).trim()}</p>}
            </>
          )}
        </div>
        <p className="mt-1 px-1 text-[11px] text-slate-500">
          {name} · {time(item.at)}
          {status && <> · {status}</>}
          {!mine && item.read === false && <span className="ml-1.5 font-semibold text-navy-500">● New</span>}
        </p>
      </div>
    </div>
  );
}

/** The conversation, oldest first, with a date line whenever the day changes. */
export function Messages({ items, clientName, clientId }: { items: ConversationItem[]; clientName: string; clientId?: string }) {
  return (
    <div className="space-y-3">
      {items.map((i, idx) => (
        <div key={i.id} className="space-y-3">
          {(idx === 0 || dayKey(items[idx - 1].at) !== dayKey(i.at)) && (
            <div className="flex items-center gap-3 py-1 text-[11px] font-medium uppercase tracking-wide text-slate-500">
              <span className="h-px flex-1 bg-line" />
              {dayLabel(i.at)}
              <span className="h-px flex-1 bg-line" />
            </div>
          )}
          <Bubble item={i} clientName={clientName} clientId={clientId} />
        </div>
      ))}
    </div>
  );
}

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
          <Messages items={thread.items} clientName={client.fullName} clientId={client.id} />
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
