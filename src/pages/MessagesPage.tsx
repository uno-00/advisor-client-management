// Messages: every conversation in which a client wrote — replies to emails sent from AdvisorDesk and emails a client
// started (from the address saved in their profile). Left: the conversations, newest first; right: the chat and a
// reply box. On phones the list shows first, and opening a conversation shows only the chat (with a back button).
import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, MessagesSquare, RefreshCw, UserRound } from 'lucide-react';
import { FilterBar } from '@/components/data/FilterBar';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState, Skeleton } from '@/components/ui/Feedback';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { PageHeader, SegmentTabs } from '@/components/layout/PageParts';
import { useToast } from '@/context/ToastContext';
import { Messages } from '@/features/clients/components/EmailsPanel';
import { ReplyComposer } from '@/features/email/ReplyComposer';
import { useCheckReplies, useLiveReplyCheck, useMarkThreadRead, useMessageThread, useMessages } from '@/features/modules/hooks';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { userMessage } from '@/services';
import { cn, timeAgo } from '@/lib/utils';
import type { MailboxStatus, MessageThreadRow } from '@/types/modules';

type Status = 'all' | 'unread';
const DEFAULTS = { status: 'all', q: '', thread: '' };

function mailboxLine(m: MailboxStatus): string {
  if (!m.configured) return 'No email account is connected here, so clients’ messages are not read.';
  if (m.error) return `Last check had a problem: ${m.error}`;
  if (!m.checkedAt) return 'Your mailbox is checked every minute.';
  return `Checked ${timeAgo(m.checkedAt)}. New messages appear within about 20 seconds while this page is open. Only emails from your clients’ addresses are shown.`;
}

/** "3:05 PM" today, "Yesterday", "Nov 28" this year, else "Nov 28, 2025" (Philippine time). */
function listTime(iso: string): string {
  const tz = 'Asia/Manila';
  const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: tz });
  const d = new Date(iso);
  const now = new Date();
  if (day(d) === day(now)) return d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: tz });
  if (day(d) === day(new Date(now.getTime() - 86_400_000))) return 'Yesterday';
  const sameYear = d.toLocaleDateString('en-CA', { year: 'numeric', timeZone: tz }) === now.toLocaleDateString('en-CA', { year: 'numeric', timeZone: tz });
  return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }), timeZone: tz });
}

export default function MessagesPage() {
  const toast = useToast();
  const { filters, setFilters } = useUrlFilters(DEFAULTS);
  const status = filters.status as Status;
  const selected = filters.thread || null;
  const { data, isPending, isError, refetch } = useMessages({ status, q: filters.q });
  const check = useCheckReplies();
  useLiveReplyCheck(true, (n) => toast({ kind: 'info', title: n === 1 ? 'New message' : `${n} new messages`, description: 'It is at the top of the list.' }));

  const checkNow = () =>
    check.mutate(undefined, {
      onSuccess: (r) => toast(r.error ? { kind: 'error', title: 'Could not check for messages', description: r.error } : { kind: 'success', title: r.saved ? `${r.saved} new ${r.saved === 1 ? 'message' : 'messages'}` : 'No new messages' }),
      onError: (e) => toast({ kind: 'error', title: 'Could not check for messages', description: userMessage(e) }),
    });

  return (
    <div className="mx-auto max-w-[1200px] space-y-5">
      {/* On phones an open conversation gets the whole screen (the title comes back with the back button). */}
      <div className={cn('space-y-3', selected && 'hidden lg:block')}>
        <PageHeader
          title="Messages"
          subtitle="Clients’ replies to your emails, and emails clients send you from the address in their profile."
          actions={data?.mailbox.configured ? <Button variant="secondary" leftIcon={<RefreshCw className="h-4 w-4" />} loading={check.isPending} onClick={checkNow}>Check now</Button> : undefined}
        />
        {data && <p className={cn('text-xs', data.mailbox.error ? 'text-amber-700' : 'text-slate-500')}>{mailboxLine(data.mailbox)}</p>}
      </div>

      <Card className="overflow-hidden">
        <div className={cn('grid min-h-[480px] lg:h-[calc(100dvh-15rem)] lg:grid-cols-[340px_minmax(0,1fr)]', selected ? 'h-[calc(100dvh-9rem)]' : 'h-[calc(100dvh-15rem)]')}>
          {/* Conversation list */}
          <div className={cn('flex min-h-0 flex-col border-line lg:border-r', selected && 'hidden lg:flex')}>
            <div className="space-y-2.5 border-b border-line p-3">
              <FilterBar search={filters.q} onSearchChange={(q) => setFilters({ q })} searchPlaceholder="Search name, subject or message" />
              <SegmentTabs<Status>
                label="Show"
                value={status}
                onChange={(s) => setFilters({ status: s })}
                items={[{ key: 'all', label: 'All' }, { key: 'unread', label: 'Unread', count: data?.unread || undefined }]}
              />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {isError ? (
                <div className="p-3"><ErrorState inline title="Couldn't load messages" onRetry={() => void refetch()} /></div>
              ) : isPending || !data ? (
                <div className="space-y-2 p-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
              ) : data.rows.length === 0 ? (
                <div className="py-10">
                  <EmptyState
                    icon={<MessagesSquare className="h-5 w-5" />}
                    title={filters.q || status === 'unread' ? 'No conversations match' : 'No messages yet'}
                    description={filters.q || status === 'unread' ? 'Try another search or show all.' : 'When a client replies to your email, or emails you from the address in their profile, it shows up here.'}
                  />
                </div>
              ) : (
                <ul aria-label="Conversations">
                  {data.rows.map((r) => <Row key={r.key} row={r} active={r.key === selected} onOpen={() => setFilters({ thread: r.key })} />)}
                </ul>
              )}
            </div>
          </div>

          {/* Chat */}
          <div className={cn('min-h-0 flex-col', selected ? 'flex' : 'hidden lg:flex')}>
            {selected ? (
              <ThreadView key={selected} threadKey={selected} onBack={() => setFilters({ thread: '' })} />
            ) : (
              <div className="flex flex-1 items-center justify-center p-6">
                <EmptyState icon={<MessagesSquare className="h-5 w-5" />} title="Choose a conversation" description="Pick a conversation on the left to read it and reply." />
              </div>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}

function Row({ row: r, active, onOpen }: { row: MessageThreadRow; active: boolean; onOpen: () => void }) {
  const unread = r.unread > 0;
  return (
    <li>
      <button
        onClick={onOpen}
        aria-current={active ? 'true' : undefined}
        className={cn('flex w-full items-start gap-3 border-b border-line px-3 py-3 text-left cursor-pointer transition-colors', active ? 'bg-slate-100' : 'hover:bg-slate-50')}
      >
        <Avatar name={r.clientName} size="sm" />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={cn('min-w-0 flex-1 truncate text-sm', unread ? 'font-semibold text-slate-900' : 'font-medium text-slate-700')}>{r.clientName}</span>
            <span className={cn('shrink-0 text-[11px]', unread ? 'font-semibold text-navy-500' : 'text-slate-500')}>{listTime(r.lastAt)}</span>
          </span>
          <span className={cn('block truncate text-xs', unread ? 'font-medium text-slate-800' : 'text-slate-600')}>{r.subject}</span>
          <span className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-xs text-slate-500">{r.lastFrom === 'you' && 'You: '}{r.preview}</span>
            {unread && <span className="shrink-0 rounded-full bg-navy-500 px-1.5 py-px text-[10.5px] font-semibold text-white" aria-label={`${r.unread} new`}>{r.unread}</span>}
          </span>
        </span>
      </button>
    </li>
  );
}

function ThreadView({ threadKey, onBack }: { threadKey: string; onBack: () => void }) {
  const { data: t, isPending, isError, refetch } = useMessageThread(threadKey);
  const markRead = useMarkThreadRead();
  const scroller = useRef<HTMLDivElement>(null);
  const count = t?.items.length ?? 0;

  // Opening a conversation marks the client's messages as read (in AdvisorDesk only — nothing changes in Gmail).
  useEffect(() => {
    if (t && t.unread > 0) {
      const id = setTimeout(() => markRead.mutate(threadKey), 1000);
      return () => clearTimeout(id);
    }
  }, [t?.unread, threadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Newest message in view, like a chat.
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [count]);

  const header = (
    <div className="flex items-center gap-3 border-b border-line px-3 py-2.5 sm:px-4">
      <button onClick={onBack} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer lg:hidden" aria-label="Back to conversations">
        <ArrowLeft className="h-5 w-5" />
      </button>
      {t ? (
        <>
          <Avatar name={t.client.name} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-900">{t.client.name}</p>
            <p className="truncate text-xs text-slate-500">{t.subject}{t.client.email ? ` · ${t.client.email}` : ''}</p>
          </div>
          {t.client.id && (
            <Link to={`/clients/${t.client.id}?tab=emails`} className="hidden shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 sm:inline-flex">
              <UserRound className="h-4 w-4" /> Profile
            </Link>
          )}
        </>
      ) : (
        <div className="flex-1"><Skeleton className="h-8 w-48" /></div>
      )}
    </div>
  );

  if (isError) {
    return (
      <>
        {header}
        <div className="p-4"><ErrorState inline title="Couldn't load this conversation" onRetry={() => void refetch()} /></div>
      </>
    );
  }

  return (
    <>
      {header}
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-5">
        {isPending || !t ? <Skeleton className="h-48 w-full" /> : <Messages items={t.items} clientName={t.client.name} clientId={t.client.id} />}
      </div>
      {t?.replyToId && (
        <div className="border-t border-line p-3">
          <ReplyComposer replyId={t.replyToId} to={t.client.email ? `${t.client.name} <${t.client.email}>` : t.client.name} subject={t.subject} rows={3} />
        </div>
      )}
    </>
  );
}
