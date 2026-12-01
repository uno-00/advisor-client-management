// Messages: every conversation in which a client wrote — replies to emails sent from AdvisorDesk and emails a client
// started (from the address saved in their profile). Left: the inbox, grouped by day; right: the conversation and a
// reply box. On phones the inbox shows first, and opening a conversation gives it the whole screen (back button).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Inbox, MessagesSquare, RefreshCw, UserRound } from 'lucide-react';
import { FilterBar } from '@/components/data/FilterBar';
import { Avatar } from '@/components/ui/Avatar';
import { Card } from '@/components/ui/Card';
import { EmptyState, Skeleton } from '@/components/ui/Feedback';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { PageHeader, SegmentTabs } from '@/components/layout/PageParts';
import { useToast } from '@/context/ToastContext';
import { ChatMessages } from '@/features/email/ChatMessages';
import { ReplyComposer } from '@/features/email/ReplyComposer';
import { useCheckReplies, useLiveReplyCheck, useMarkThreadRead, useMessageThread, useMessages } from '@/features/modules/hooks';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { userMessage } from '@/services';
import { cn, timeAgo } from '@/lib/utils';
import type { MailboxStatus, MessageThreadRow } from '@/types/modules';

type Status = 'all' | 'unread';
const DEFAULTS = { status: 'all', q: '', thread: '' };
const TZ = 'Asia/Manila';
const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: TZ });

/** "3:05 PM" today, "Yesterday", "Mon" this week, "Nov 28" this year, else "Nov 28, 2025" (Philippine time). */
function listTime(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  if (dayKey(d) === dayKey(now)) return d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
  if (dayKey(d) === dayKey(new Date(now.getTime() - 86_400_000))) return 'Yesterday';
  if (now.getTime() - d.getTime() < 6 * 86_400_000) return d.toLocaleDateString('en-PH', { weekday: 'short', timeZone: TZ });
  const sameYear = d.toLocaleDateString('en-CA', { year: 'numeric', timeZone: TZ }) === now.toLocaleDateString('en-CA', { year: 'numeric', timeZone: TZ });
  return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }), timeZone: TZ });
}

/** Inbox sections: Today, Yesterday, This week, Earlier. */
function section(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  if (dayKey(d) === dayKey(now)) return 'Today';
  if (dayKey(d) === dayKey(new Date(now.getTime() - 86_400_000))) return 'Yesterday';
  if (now.getTime() - d.getTime() < 7 * 86_400_000) return 'This week';
  return 'Earlier';
}

/** A small live-status pill: green when the mailbox is being watched, amber on a problem, grey when none is connected. */
function MailboxPill({ m }: { m?: MailboxStatus }) {
  if (!m) return null;
  const state = !m.configured ? 'off' : m.error ? 'error' : 'live';
  const label = state === 'off' ? 'No mailbox connected' : state === 'error' ? 'Mailbox problem' : m.checkedAt ? `Live · checked ${timeAgo(m.checkedAt)}` : 'Live';
  const detail =
    state === 'off' ? 'No email account is connected here, so clients’ messages are not read.'
    : state === 'error' ? `Last check had a problem: ${m.error}`
    : 'Your mailbox is checked every minute, and about every 20 seconds while this page is open. Only emails from your clients’ addresses are shown.';
  return (
    <span title={detail} className={cn('inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ring-1', state === 'live' ? 'text-emerald-700 ring-emerald-500/30 bg-emerald-500/10' : state === 'error' ? 'text-amber-700 ring-amber-500/30 bg-amber-500/10' : 'text-slate-500 ring-line bg-slate-500/5')}>
      <span className="relative flex h-2 w-2">
        {state === 'live' && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60" />}
        <span className={cn('relative inline-flex h-2 w-2 rounded-full', state === 'live' ? 'bg-emerald-500' : state === 'error' ? 'bg-amber-500' : 'bg-slate-400')} />
      </span>
      {label}
    </span>
  );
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

  const sections = useMemo(() => {
    const out: { title: string; rows: MessageThreadRow[] }[] = [];
    for (const r of data?.rows ?? []) {
      const t = section(r.lastAt);
      const last = out[out.length - 1];
      if (last?.title === t) last.rows.push(r);
      else out.push({ title: t, rows: [r] });
    }
    return out;
  }, [data?.rows]);

  return (
    <div className="mx-auto max-w-[1200px] space-y-4">
      {/* On phones an open conversation gets the whole screen (the title comes back with the back button). */}
      <div className={cn(selected && 'hidden lg:block')}>
        <PageHeader
          title="Messages"
          subtitle="Your email conversations with clients."
          actions={
            <>
              <MailboxPill m={data?.mailbox} />
              {data?.mailbox.configured && (
                <button
                  onClick={checkNow}
                  disabled={check.isPending}
                  aria-label="Check now"
                  title="Check the mailbox now"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 ring-1 ring-line hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw className={cn('h-4 w-4', check.isPending && 'animate-spin')} />
                </button>
              )}
            </>
          }
        />
      </div>

      <Card className="overflow-hidden">
        <div className={cn('grid min-h-[480px] grid-cols-1 lg:h-[calc(100dvh-12.5rem)] lg:grid-cols-[340px_minmax(0,1fr)]', selected ? 'h-[calc(100dvh-9rem)]' : 'h-[calc(100dvh-13rem)]')}>
          {/* Inbox */}
          <div className={cn('flex min-h-0 min-w-0 flex-col border-line lg:border-r', selected && 'hidden lg:flex')}>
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
                <div className="space-y-3 p-3">
                  {[0, 1, 2, 3].map((i) => (
                    <div key={i} className="flex gap-3"><Skeleton className="h-9 w-9 rounded-full" /><div className="flex-1 space-y-1.5"><Skeleton className="h-3.5 w-2/3" /><Skeleton className="h-3 w-full" /></div></div>
                  ))}
                </div>
              ) : data.rows.length === 0 ? (
                <div className="py-12">
                  <EmptyState
                    icon={<Inbox className="h-5 w-5" />}
                    title={filters.q || status === 'unread' ? 'No conversations match' : 'No messages yet'}
                    description={filters.q || status === 'unread' ? 'Try another search or show all.' : 'When a client replies to your email, or emails you from the address in their profile, it shows up here.'}
                  />
                </div>
              ) : (
                <ul aria-label="Conversations">
                  {sections.map((s) => (
                    <li key={s.title}>
                      <p className="sticky top-0 z-[1] bg-surface/95 px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400 backdrop-blur">{s.title}</p>
                      <ul>
                        {s.rows.map((r) => <Row key={r.key} row={r} active={r.key === selected} onOpen={() => setFilters({ thread: r.key })} />)}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Conversation */}
          <div className={cn('min-h-0 min-w-0 flex-col', selected ? 'flex' : 'hidden lg:flex')}>
            {selected ? (
              <ThreadView key={selected} threadKey={selected} onBack={() => setFilters({ thread: '' })} />
            ) : (
              <div className="flex flex-1 items-center justify-center bg-slate-50/50 p-6">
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
    <li className="px-2 pb-0.5">
      <button
        onClick={onOpen}
        aria-current={active ? 'true' : undefined}
        className={cn(
          'relative flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer',
          active ? 'bg-navy-500/10' : 'hover:bg-slate-500/5',
        )}
      >
        {active && <span className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-navy-500" aria-hidden />}
        <span className="relative shrink-0">
          <Avatar name={r.clientName} size="sm" />
          {unread && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-navy-500 ring-2 ring-surface" aria-hidden />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={cn('min-w-0 flex-1 truncate text-sm', unread ? 'font-semibold text-slate-900' : 'font-medium text-slate-800')}>{r.clientName}</span>
            <span className={cn('shrink-0 text-[11px] tabular-nums', unread ? 'font-semibold text-navy-600' : 'text-slate-400')}>{listTime(r.lastAt)}</span>
          </span>
          <span className={cn('block truncate text-xs', unread ? 'font-medium text-slate-700' : 'text-slate-500')}>{r.subject}</span>
          <span className="mt-0.5 flex items-center gap-2">
            <span className={cn('min-w-0 flex-1 truncate text-xs', unread ? 'text-slate-600' : 'text-slate-400')}>
              {r.lastFrom === 'you' && <span className="text-slate-500">You: </span>}
              {r.preview}
            </span>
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

  // Where "New messages" goes: the first unread message when the conversation was opened (kept after marking read).
  const [newFromId, setNewFromId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (t && newFromId === undefined) setNewFromId(t.items.find((i) => i.direction === 'in' && i.read === false)?.id ?? null);
  }, [t, newFromId]);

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
    <div className="flex items-center gap-3 border-b border-line px-3 py-3 sm:px-5">
      <button onClick={onBack} className="-ml-1 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer lg:hidden" aria-label="Back to conversations">
        <ArrowLeft className="h-5 w-5" />
      </button>
      {t ? (
        <>
          <Avatar name={t.client.name} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-semibold leading-tight text-slate-900">{t.client.name}</p>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {t.client.email ?? ''}
              {t.client.email && <span aria-hidden> · </span>}
              {count} {count === 1 ? 'message' : 'messages'}
            </p>
          </div>
          {t.client.id && (
            <Link to={`/clients/${t.client.id}?tab=emails`} className="flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-slate-600 ring-1 ring-line hover:bg-slate-100 hover:text-slate-900" title="Open the client profile">
              <UserRound className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Profile</span>
            </Link>
          )}
        </>
      ) : (
        <div className="flex flex-1 items-center gap-3"><Skeleton className="h-10 w-10 rounded-full" /><Skeleton className="h-8 w-48" /></div>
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
      {t && (
        <div className="border-b border-line bg-slate-50/60 px-4 py-2 sm:px-5">
          <p className="truncate text-xs text-slate-500">
            <span className="font-medium text-slate-600">Subject:</span> {t.subject}
          </p>
        </div>
      )}
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto bg-slate-50/40 px-3 py-5 sm:px-6">
        {isPending || !t ? (
          <div className="space-y-4">
            <Skeleton className="h-14 w-2/3" />
            <Skeleton className="ml-auto h-10 w-1/2" />
            <Skeleton className="h-12 w-3/5" />
          </div>
        ) : (
          <ChatMessages items={t.items} clientName={t.client.name} clientId={t.client.id} newFromId={newFromId ?? null} />
        )}
      </div>
      {t?.replyToId && (
        <div className="border-t border-line bg-surface p-3 sm:px-5">
          <ReplyComposer replyId={t.replyToId} to={t.client.email ? `${t.client.name} <${t.client.email}>` : t.client.name} subject={t.subject} />
        </div>
      )}
    </>
  );
}
