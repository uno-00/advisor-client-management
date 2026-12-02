// Answer a client's message, in the same email thread — a chat-style box: it grows as you type, Ctrl/⌘ + Enter sends.
// "Send" asks once to confirm (your own Send is the approval, BR-SAFE-02); "Draft" keeps it in Email Center → Approvals;
// "Schedule" picks a send-at date and time (Philippine time) and saves it approved for that moment.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Clock3, Save, Send, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/FormField';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { useToast } from '@/context/ToastContext';
import { useAnswerReply } from '@/features/modules/hooks';
import { useEmailDelivery } from '@/hooks/useSystemStatus';
import { formatScheduleAt, nowManilaMinute } from '@/lib/manila';
import { toFieldErrors } from '@/lib/formErrors';
import { cn } from '@/lib/utils';
import { InsertCalendlyLink } from './InsertCalendlyLink';
import { userMessage } from '@/services';

interface Props {
  replyId: string;
  /** Who the answer goes to, e.g. "Ysa Victorio <ysa@example.com>". */
  to: string;
  subject: string;
  onDone?: () => void;
  autoFocus?: boolean;
  /** Starting height of the text box, in lines (it grows as you type). */
  rows?: number;
}

const reSubject = (s: string) => `Re: ${s.replace(/^(re:\s*)+/i, '')}`;
const MAX_HEIGHT = 220;
const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);

export function ReplyComposer({ replyId, to, subject, onDone, autoFocus, rows = 2 }: Props) {
  const toast = useToast();
  const answer = useAnswerReply();
  const delivery = useEmailDelivery();
  const box = useRef<HTMLTextAreaElement>(null);
  const [body, setBody] = useState('');
  const [schedule, setSchedule] = useState('');
  const [showSchedule, setShowSchedule] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const name = to.replace(/\s*<[^>]*>\s*$/, '') || to;

  // Grow with the text, up to a limit (then it scrolls).
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [body]);
  useEffect(() => setErrors({}), [body, schedule]);

  const submit = (mode: 'send' | 'draft') => {
    setErrors({});
    if (!body.trim()) return setErrors({ body: 'Write your reply first.' });
    answer.mutate(
      { id: replyId, input: { body, mode, scheduledFor: mode === 'draft' && schedule ? schedule : undefined } },
      {
        onSuccess: () => {
          setConfirm(false);
          setBody('');
          setSchedule('');
          setShowSchedule(false);
          toast(
            mode === 'send'
              ? { kind: 'success', title: delivery === 'on' ? 'Reply sent' : 'Reply recorded as sent', description: `To ${to}` }
              : { kind: 'success', title: schedule ? 'Reply scheduled' : 'Reply saved as a draft', description: schedule ? `It will be sent on ${formatScheduleAt(schedule)}.` : 'Approve and send it from Email Center → Approvals.' },
          );
          onDone?.();
        },
        onError: (e) => {
          setConfirm(false);
          const fe = toFieldErrors(e);
          if (fe) setErrors(fe);
          else toast({ kind: 'error', title: 'Could not send the reply', description: userMessage(e) });
        },
      },
    );
  };

  const askToSend = () => (body.trim() ? setConfirm(true) : setErrors({ body: 'Write your reply first.' }));
  const error = errors.body ?? errors.scheduledFor;

  return (
    <div>
      <div className={cn('rounded-2xl bg-surface ring-1 transition-shadow focus-within:ring-2', error ? 'ring-red-400 focus-within:ring-red-400' : 'ring-line focus-within:ring-navy-500/50')}>
        {showSchedule && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 text-xs text-slate-600">
            <Clock3 className="h-4 w-4 text-sky-600" aria-hidden />
            <label htmlFor={`reply-at-${replyId}`} className="font-medium">Send on</label>
            <Input id={`reply-at-${replyId}`} type="datetime-local" min={nowManilaMinute()} value={schedule} onChange={(e) => setSchedule(e.target.value)} className="h-8 w-auto text-xs" error={errors.scheduledFor} />
            <span className="text-slate-500">Philippine time · approved and sent automatically then</span>
            <button type="button" className="ml-auto rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer" aria-label="Cancel scheduling" onClick={() => (setShowSchedule(false), setSchedule(''))}>
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        <textarea
          ref={box}
          id={`reply-${replyId}`}
          aria-label="Your reply"
          aria-invalid={!!errors.body}
          rows={rows}
          maxLength={5000}
          autoFocus={autoFocus}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              if (schedule) submit('draft');
              else askToSend();
            }
          }}
          placeholder={`Reply to ${name}…`}
          className="block w-full resize-none bg-transparent px-4 pt-3 pb-1 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none"
        />
        <div className="flex items-center gap-1.5 px-2 pb-2 pt-1">
          <InsertCalendlyLink compact body={body} onChange={setBody} />
          {!showSchedule && (
            <Button type="button" variant="ghost" size="sm" leftIcon={<Clock3 className="h-4 w-4" />} onClick={() => setShowSchedule(true)} aria-label="Schedule instead">
              <span className="hidden sm:inline">Schedule</span>
            </Button>
          )}
          <Button type="button" variant="ghost" size="sm" leftIcon={<Save className="h-4 w-4" />} loading={answer.isPending && !confirm} onClick={() => submit('draft')} aria-label={schedule ? 'Schedule' : 'Save as draft'}>
            <span className="hidden sm:inline">{schedule ? 'Schedule' : 'Draft'}</span>
          </Button>
          <p className="min-w-0 flex-1 truncate px-1 text-xs text-slate-500" title={`To ${to}`}>
            {reSubject(subject)}
          </p>
          <kbd className="hidden rounded border border-line px-1.5 py-0.5 font-sans text-[10px] text-slate-500 md:inline">{isMac ? '⌘' : 'Ctrl'} ↵</kbd>
          <Button type="button" variant="gold" size="sm" leftIcon={<Send className="h-4 w-4" />} disabled={!!schedule} onClick={askToSend} aria-label="Send reply">
            Send
          </Button>
        </div>
      </div>
      {error && <p className="mt-1.5 px-1 text-xs text-red-600" role="alert">{error}</p>}
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Send this reply?"
        confirmLabel="Send reply"
        loading={answer.isPending}
        consequences={[`To: ${to}`, `Subject: ${reSubject(subject)}`, delivery === 'on' ? 'It is sent now from your email account and stays in the same conversation.' : 'No email service is set up here, so it is only recorded as sent.']}
        onConfirm={() => submit('send')}
      />
    </div>
  );
}
