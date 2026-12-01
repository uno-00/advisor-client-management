// Answer a client's reply, in the same email thread. "Send reply" sends it now (your own Send is the approval);
// "Save as draft" keeps it in Email Center → Approvals (optionally with a send-at date and time).
import { useState } from 'react';
import { Save, Send } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Field, Input, Textarea } from '@/components/ui/FormField';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { useToast } from '@/context/ToastContext';
import { useAnswerReply } from '@/features/modules/hooks';
import { useEmailDelivery } from '@/hooks/useSystemStatus';
import { formatScheduleAt, nowManilaMinute } from '@/lib/manila';
import { toFieldErrors } from '@/lib/formErrors';
import { userMessage } from '@/services';

interface Props {
  replyId: string;
  /** Who the answer goes to, e.g. "Ysa Victorio <ysa@example.com>". */
  to: string;
  subject: string;
  onDone?: () => void;
  autoFocus?: boolean;
  /** Height of the text box (default 5 lines). */
  rows?: number;
}

const reSubject = (s: string) => `Re: ${s.replace(/^(re:\s*)+/i, '')}`;

export function ReplyComposer({ replyId, to, subject, onDone, autoFocus, rows = 5 }: Props) {
  const toast = useToast();
  const answer = useAnswerReply();
  const delivery = useEmailDelivery();
  const [body, setBody] = useState('');
  const [schedule, setSchedule] = useState('');
  const [showSchedule, setShowSchedule] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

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

  return (
    <div className="space-y-3 rounded-xl border border-line bg-slate-50/60 p-3">
      <p className="text-xs text-slate-500">
        Reply to <span className="font-medium text-slate-700">{to}</span> · {reSubject(subject)}
      </p>
      <Field label="Your reply" htmlFor={`reply-${replyId}`} error={errors.body}>
        <Textarea id={`reply-${replyId}`} rows={rows} maxLength={5000} autoFocus={autoFocus} value={body} onChange={(e) => setBody(e.target.value)} error={errors.body} placeholder="Write your reply…" />
      </Field>
      {showSchedule && (
        <Field label="Send on (optional)" htmlFor={`reply-at-${replyId}`} error={errors.scheduledFor} hint="Philippine time. The draft is approved and sent automatically at that moment.">
          <Input id={`reply-at-${replyId}`} type="datetime-local" min={nowManilaMinute()} value={schedule} onChange={(e) => setSchedule(e.target.value)} error={errors.scheduledFor} />
        </Field>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {!showSchedule && (
          <button type="button" className="mr-auto text-xs font-medium text-navy-600 hover:underline cursor-pointer" onClick={() => setShowSchedule(true)}>
            Schedule instead
          </button>
        )}
        <Button variant="secondary" leftIcon={<Save className="h-4 w-4" />} loading={answer.isPending && !confirm} onClick={() => submit('draft')}>
          {schedule ? 'Schedule' : 'Save as draft'}
        </Button>
        <Button variant="gold" leftIcon={<Send className="h-4 w-4" />} disabled={!!schedule} onClick={() => (body.trim() ? setConfirm(true) : setErrors({ body: 'Write your reply first.' }))}>
          Send reply
        </Button>
      </div>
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
