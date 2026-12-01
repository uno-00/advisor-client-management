// A conversation, oldest first, in the style of a modern chat: consecutive messages from the same side are grouped
// (one avatar and one time line per group), a date pill whenever the day changes, a "New messages" line before the
// client's unread messages, delivery status icons on your emails, and the quoted earlier email folded behind "•••".
import { useState } from 'react';
import { Ban, Check, CheckCheck, Clock3, Hourglass, MoreHorizontal } from 'lucide-react';
import advisorPhoto from '@/assets/advisor-avatar.jpg';
import { Avatar } from '@/components/ui/Avatar';
import { AttachmentList } from '@/features/email/AttachmentList';
import { formatScheduleAt } from '@/lib/manila';
import { cn } from '@/lib/utils';
import type { ConversationItem } from '@/types/modules';

const TZ = 'Asia/Manila';
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
const full = (iso: string) => new Date(iso).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: TZ });
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: TZ });
const dayLabel = (iso: string) => {
  const k = dayKey(iso);
  if (k === dayKey(new Date().toISOString())) return 'Today';
  if (k === dayKey(new Date(Date.now() - 86_400_000).toISOString())) return 'Yesterday';
  return new Date(iso).toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', timeZone: TZ });
};

/** Messages from the same side, the same day and within 10 minutes of each other read as one group. */
const GROUP_GAP_MS = 10 * 60_000;

function Status({ item }: { item: ConversationItem }) {
  if (item.direction !== 'out' || !item.status) return null;
  const s = item.status;
  const [Icon, label, tone] =
    s === 'sent' ? [CheckCheck, 'Sent', 'text-emerald-600']
    : s === 'approved' && item.scheduledFor ? [Clock3, `Scheduled · ${formatScheduleAt(item.scheduledFor, false)}`, 'text-sky-600']
    : s === 'approved' ? [Check, 'Approved', 'text-sky-600']
    : s === 'pending_approval' ? [Hourglass, 'Waiting for your approval', 'text-amber-600']
    : [Ban, s === 'rejected' ? 'Rejected' : 'Cancelled', 'text-slate-400'];
  return (
    <span className={cn('inline-flex items-center gap-1', tone)}>
      <Icon className="h-3.5 w-3.5" aria-hidden /> {label}
    </span>
  );
}

function Bubble({ item, clientId, first, last }: { item: ConversationItem; clientId?: string; first: boolean; last: boolean }) {
  const [more, setMore] = useState(false);
  const [quoted, setQuoted] = useState(false);
  const mine = item.direction === 'out';
  const long = item.body.length > 700;
  const text = more || !long ? item.body : `${item.body.slice(0, 700).trimEnd()}…`;
  const quote = item.fullBody ? item.fullBody.slice(item.body.length).trim() : '';
  return (
    <div
      title={full(item.at)}
      className={cn(
        'w-fit max-w-full px-3.5 py-2 text-sm leading-relaxed shadow-sm',
        mine ? 'bg-navy-500/15 text-slate-900 ring-1 ring-navy-500/20' : 'bg-surface text-slate-900 ring-1 ring-line',
        // Rounded like a chat: on the avatar's side, corners between bubbles of one group are tight.
        'rounded-2xl',
        mine
          ? first && last ? 'rounded-br-md' : first ? 'rounded-br-md' : last ? 'rounded-tr-md' : 'rounded-r-md'
          : first && last ? 'rounded-bl-md' : first ? 'rounded-bl-md' : last ? 'rounded-tl-md' : 'rounded-l-md',
      )}
    >
      <p className="whitespace-pre-wrap break-words">{text}</p>
      {long && (
        <button className="mt-1 text-xs font-medium text-navy-600 hover:underline cursor-pointer" onClick={() => setMore((v) => !v)}>
          {more ? 'Show less' : 'Show more'}
        </button>
      )}
      {item.attachments?.length ? <AttachmentList names={item.attachments} replyId={item.replyId} clientId={clientId} /> : null}
      {quote && (
        <>
          <button
            className="mt-1.5 inline-flex h-5 items-center rounded-full bg-slate-500/10 px-2 text-slate-500 hover:bg-slate-500/20 hover:text-slate-800 cursor-pointer"
            onClick={() => setQuoted((v) => !v)}
            aria-expanded={quoted}
            aria-label={quoted ? 'Hide the earlier message' : 'Show the earlier message'}
            title={quoted ? 'Hide the earlier message' : 'Show the earlier message'}
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
          {quoted && <p className="mt-2 whitespace-pre-wrap border-l-2 border-slate-300 pl-3 text-xs leading-relaxed text-slate-500">{quote}</p>}
        </>
      )}
    </div>
  );
}

interface Props {
  items: ConversationItem[];
  clientName: string;
  clientId?: string;
  /** Where "New messages" goes, remembered when the conversation was opened (it stays after they are marked read). */
  newFromId?: string | null;
}

export function ChatMessages({ items, clientName, clientId, newFromId }: Props) {
  // Build groups (and note where a new day starts and where the unread messages begin).
  const firstUnread = newFromId !== undefined ? items.findIndex((i) => i.id === newFromId) : items.findIndex((i) => i.direction === 'in' && i.read === false);
  const groups: { items: ConversationItem[]; startIdx: number }[] = [];
  items.forEach((it, idx) => {
    const prev = items[idx - 1];
    const g = groups[groups.length - 1];
    const joins = g && prev && prev.direction === it.direction && dayKey(prev.at) === dayKey(it.at) && Date.parse(it.at) - Date.parse(prev.at) < GROUP_GAP_MS && idx !== firstUnread;
    if (joins) g.items.push(it);
    else groups.push({ items: [it], startIdx: idx });
  });

  return (
    <div className="space-y-4">
      {groups.map((g, gi) => {
        const head = g.items[0];
        const tail = g.items[g.items.length - 1];
        const mine = head.direction === 'out';
        const newDay = gi === 0 || dayKey(groups[gi - 1].items[0].at) !== dayKey(head.at);
        const name = mine ? 'You' : (head.fromName ?? clientName);
        return (
          <div key={head.id} className="space-y-4">
            {newDay && (
              <div className="flex justify-center" role="separator" aria-label={dayLabel(head.at)}>
                <span className="rounded-full bg-slate-500/10 px-3 py-1 text-[11px] font-medium text-slate-500">{dayLabel(head.at)}</span>
              </div>
            )}
            {g.startIdx === firstUnread && (
              <div className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-wide text-navy-600" role="separator" aria-label="New messages">
                <span className="h-px flex-1 bg-navy-500/40" /> New messages <span className="h-px flex-1 bg-navy-500/40" />
              </div>
            )}
            <div className={cn('flex items-end gap-2.5', mine && 'flex-row-reverse')}>
              <div className="w-8 shrink-0">{mine ? <Avatar name="You" src={advisorPhoto} size="sm" /> : <Avatar name={clientName} size="sm" />}</div>
              <div className={cn('flex min-w-0 max-w-[78%] flex-col gap-1', mine ? 'items-end' : 'items-start')}>
                {g.items.map((it, i) => (
                  <Bubble key={it.id} item={it} clientId={clientId} first={i === 0} last={i === g.items.length - 1} />
                ))}
                <p className="flex flex-wrap items-center gap-x-1.5 px-1 text-[11px] text-slate-500">
                  <span className="font-medium text-slate-600">{name}</span>
                  <span aria-hidden>·</span>
                  <time dateTime={tail.at} title={full(tail.at)}>{time(tail.at)}</time>
                  {mine && tail.status && (
                    <>
                      <span aria-hidden>·</span>
                      <Status item={tail} />
                    </>
                  )}
                </p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
