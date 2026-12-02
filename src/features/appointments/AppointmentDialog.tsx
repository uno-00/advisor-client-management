// One appointment: when, with whom (link to the client's profile when they are one of the advisor's clients), status,
// notes; tick it off (it took place) or reopen it, or delete it. Used by Appointments/Meetings/Consultation, Tasks &
// Follow-ups and the Calendar. Cancelled, no-show and rescheduled are set on the Appointments page.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, RotateCcw, Trash2, UserRound } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { useToast } from '@/context/ToastContext';
import { useCrmMutation } from '@/features/modules/hooks';
import { api, userMessage } from '@/services';
import type { AppointmentStatus } from '@/types/domain';
import { APPOINTMENT_STATUS_LABEL, APPOINTMENT_STATUS_TONE } from './constants';

export interface AppointmentView {
  id: string;
  title: string;
  type?: string;
  date: string;
  time?: string;
  clientName?: string;
  clientId?: string;
  notes?: string;
  status?: AppointmentStatus;
  completed?: boolean;
}

const longDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
export const time12 = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

export function AppointmentDialog({ appt: a, onClose }: { appt: AppointmentView; onClose: () => void }) {
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const remove = useCrmMutation((id: string) => api.appointments.remove(id));
  const toggle = useCrmMutation(({ id, done }: { id: string; done: boolean }) => (done ? api.appointments.complete(id) : api.appointments.reopen(id)));
  const when = `${longDay(a.date)}${a.time ? ` · ${time12(a.time)}` : ''}`;

  const setDone = (done: boolean) =>
    toggle.mutate(
      { id: a.id, done },
      {
        onSuccess: () => {
          toast({ kind: done ? 'success' : 'info', title: done ? 'Appointment done' : 'Appointment reopened', description: a.title });
          onClose();
        },
        onError: (e) => toast({ kind: 'error', title: 'Could not update the appointment', description: userMessage(e) }),
      },
    );

  return (
    <>
      <Modal
        open={!confirm}
        onClose={onClose}
        title={a.title}
        description={a.type ?? 'Appointment'}
        footer={
          <>
            <Button variant="ghost" className="mr-auto text-red-600 hover:bg-red-500/10 hover:text-red-700" leftIcon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirm(true)}>Delete</Button>
            <Button variant="secondary" onClick={onClose}>Close</Button>
            {a.completed ? (
              <Button variant="secondary" leftIcon={<RotateCcw className="h-4 w-4" />} loading={toggle.isPending} onClick={() => setDone(false)}>Reopen</Button>
            ) : (
              <Button variant="gold" leftIcon={<CheckCircle2 className="h-4 w-4" />} loading={toggle.isPending} onClick={() => setDone(true)}>Mark as done</Button>
            )}
          </>
        }
      >
        <dl className="space-y-3 text-sm">
          <div className="flex gap-3">
            <dt className="w-20 shrink-0 text-slate-500">When</dt>
            <dd className="text-slate-900">
              {when}{' '}
              {a.status && a.status !== 'scheduled' ? (
                <Badge tone={APPOINTMENT_STATUS_TONE[a.status]} className="ml-1">{APPOINTMENT_STATUS_LABEL[a.status]}</Badge>
              ) : (
                a.completed && <Badge tone="success" className="ml-1">Done</Badge>
              )}
            </dd>
          </div>
          <div className="flex gap-3">
            <dt className="w-20 shrink-0 text-slate-500">With</dt>
            <dd className="text-slate-900">
              {a.clientName || '—'}
              {a.clientId ? (
                <Link to={`/clients/${a.clientId}`} className="ml-2 inline-flex items-center gap-1 text-xs font-medium text-navy-600 hover:underline" onClick={onClose}>
                  <UserRound className="h-3.5 w-3.5" /> Open client profile
                </Link>
              ) : (
                <span className="mt-0.5 block text-xs text-slate-500">Not linked to a client in AdvisorDesk (no client with this exact name).</span>
              )}
            </dd>
          </div>
          {a.notes && (
            <div className="flex gap-3">
              <dt className="w-20 shrink-0 text-slate-500">Notes</dt>
              <dd className="whitespace-pre-wrap text-slate-900">{a.notes}</dd>
            </div>
          )}
        </dl>
      </Modal>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Delete this appointment?"
        tone="danger"
        confirmLabel="Delete"
        loading={remove.isPending}
        consequences={[`${a.title} — ${when}`, 'It is removed from Tasks, the Calendar and the Dashboard.']}
        onConfirm={() =>
          remove.mutate(a.id, {
            onSuccess: () => {
              toast({ kind: 'info', title: 'Appointment deleted', description: a.title });
              onClose();
            },
            onError: (err) => toast({ kind: 'error', title: 'Could not delete the appointment', description: userMessage(err) }),
          })
        }
      />
    </>
  );
}
