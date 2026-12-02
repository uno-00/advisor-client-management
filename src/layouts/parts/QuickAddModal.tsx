import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CalendarPlus, ListPlus, UserPlus } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/FormField';
import { useToast } from '@/context/ToastContext';
import { useQuickCreateClient } from '@/features/clients/hooks';
import { useCreateTask } from '@/features/tasks/hooks';
import { useCreateAppointment } from '@/features/appointments/hooks';
import { APPOINTMENT_TYPES } from '@/features/appointments/constants';
import { applyServerErrors, userMessage } from '@/services';
import { cn } from '@/lib/utils';
import { dayOffset } from '@/lib/manila';
import {
  quickClientSchema,
  quickEventSchema,
  quickTaskSchema,
  type QuickClientValues,
  type QuickEventValues,
  type QuickTaskValues,
} from '@/lib/validation';

export type QuickAddKind = 'client' | 'task' | 'event';

const tabs: { key: QuickAddKind; label: string; icon: typeof UserPlus }[] = [
  { key: 'client', label: 'Client', icon: UserPlus },
  { key: 'task', label: 'Task', icon: ListPlus },
  { key: 'event', label: 'Appointment', icon: CalendarPlus },
];

const FORM_ID = 'quick-add-form';

interface Props {
  open: boolean;
  initialKind?: QuickAddKind;
  /** Starts a new task or appointment on this day (yyyy-mm-dd). */
  initialDate?: string;
  onClose: () => void;
}

export function QuickAddModal({ open, initialKind = 'client', initialDate, onClose }: Props) {
  const [kind, setKind] = useState<QuickAddKind>(initialKind);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) setKind(initialKind);
  }, [open, initialKind]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Quick add"
      description="Capture a new record without leaving the page."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} loading={submitting}>
            Save {tabs.find((t) => t.key === kind)?.label.toLowerCase()}
          </Button>
        </>
      }
    >
      <div className="mb-5 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1" role="tablist">
        {tabs.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            role="tab"
            aria-selected={kind === key}
            onClick={() => setKind(key)}
            className={cn('flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition-colors sm:text-sm', kind === key ? 'bg-surface text-navy-800 shadow-sm' : 'text-slate-500 hover:text-slate-800')}
          >
            <Icon className="h-4 w-4" /> {label}
          </button>
        ))}
      </div>
      {kind === 'client' && <ClientForm onDone={onClose} setSubmitting={setSubmitting} />}
      {kind === 'task' && <TaskForm key={initialDate} date={initialDate} onDone={onClose} setSubmitting={setSubmitting} />}
      {kind === 'event' && <EventForm key={initialDate} date={initialDate} onDone={onClose} setSubmitting={setSubmitting} />}
    </Modal>
  );
}

interface FormProps {
  onDone: () => void;
  setSubmitting: (b: boolean) => void;
  /** Preset date (yyyy-mm-dd). */
  date?: string;
}

function FormAlert({ message }: { message: string | null }) {
  return message ? (
    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:col-span-2">
      {message}
    </p>
  ) : null;
}

function ClientForm({ onDone, setSubmitting }: FormProps) {
  const create = useQuickCreateClient();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<QuickClientValues>({
    resolver: zodResolver(quickClientSchema),
    defaultValues: { fullName: '', email: '', phone: '', birthDate: '', status: 'Prospect' },
  });

  const onSubmit = async (v: QuickClientValues) => {
    setFormError(null);
    setSubmitting(true);
    try {
      await create.mutateAsync({ ...v, status: v.status === 'Prospect' ? 'prospect' : 'active' });
      toast({ kind: 'success', title: `${v.status === 'Prospect' ? 'Prospect' : 'Client'} added`, description: v.fullName });
      onDone();
    } catch (e) {
      if (!applyServerErrors(e, setError)) setFormError(userMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form id={FORM_ID} onSubmit={handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-2" noValidate>
      <FormAlert message={formError} />
      <div className="sm:col-span-2">
        <Field label="Full name" htmlFor="fullName" required error={errors.fullName?.message}>
          <Input id="fullName" placeholder="e.g. Juan Dela Cruz" error={errors.fullName?.message} {...register('fullName')} />
        </Field>
      </div>
      <Field label="Email" htmlFor="email" required error={errors.email?.message}>
        <Input id="email" type="email" placeholder="name@email.com" error={errors.email?.message} {...register('email')} />
      </Field>
      <Field label="Mobile number" htmlFor="phone" required error={errors.phone?.message}>
        <Input id="phone" inputMode="tel" placeholder="0917 123 4567" error={errors.phone?.message} {...register('phone')} />
      </Field>
      <Field label="Birth date" htmlFor="birthDate" required error={errors.birthDate?.message}>
        <Input id="birthDate" type="date" max={dayOffset(-1)} error={errors.birthDate?.message} {...register('birthDate')} />
      </Field>
      <Field label="Type" htmlFor="status" required>
        <Select id="status" {...register('status')}>
          <option value="Prospect">Prospect</option>
          <option value="Active">Active client</option>
        </Select>
      </Field>
    </form>
  );
}

function TaskForm({ onDone, setSubmitting, date }: FormProps) {
  const create = useCreateTask();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<QuickTaskValues>({
    resolver: zodResolver(quickTaskSchema),
    defaultValues: { title: '', clientName: '', dueDate: date ?? dayOffset(0), dueTime: '', priority: 'Medium', category: 'Follow-up' },
  });

  const onSubmit = async (v: QuickTaskValues) => {
    setFormError(null);
    setSubmitting(true);
    try {
      await create.mutateAsync({ ...v, clientName: v.clientName || undefined, dueTime: v.dueTime || undefined });
      toast({ kind: 'success', title: 'Task created', description: v.title });
      onDone();
    } catch (e) {
      if (!applyServerErrors(e, setError)) setFormError(userMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form id={FORM_ID} onSubmit={handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-2" noValidate>
      <FormAlert message={formError} />
      <div className="sm:col-span-2">
        <Field label="Task" htmlFor="title" required error={errors.title?.message}>
          <Input id="title" placeholder="e.g. Call client about premium due" error={errors.title?.message} {...register('title')} />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <Field label="Related client" htmlFor="clientName" hint="Optional" error={errors.clientName?.message}>
          <Input id="clientName" placeholder="Client name" {...register('clientName')} />
        </Field>
      </div>
      <Field label="Due date" htmlFor="dueDate" required error={errors.dueDate?.message}>
        <Input id="dueDate" type="date" error={errors.dueDate?.message} {...register('dueDate')} />
      </Field>
      <Field label="Time" htmlFor="dueTime" hint="Optional">
        <Input id="dueTime" type="time" {...register('dueTime')} />
      </Field>
      <Field label="Priority" htmlFor="priority" required>
        <Select id="priority" {...register('priority')}>
          <option>High</option>
          <option>Medium</option>
          <option>Low</option>
        </Select>
      </Field>
      <Field label="Category" htmlFor="category" required>
        <Select id="category" {...register('category')}>
          {['Follow-up', 'Policy Review', 'Delivery', 'After Sales', 'Meeting', 'Admin'].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Select>
      </Field>
    </form>
  );
}

function EventForm({ onDone, setSubmitting, date }: FormProps) {
  const create = useCreateAppointment();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<QuickEventValues>({
    resolver: zodResolver(quickEventSchema),
    defaultValues: { type: 'Meeting', clientName: '', title: '', date: date ?? dayOffset(1), time: '', detail: '' },
  });

  const onSubmit = async (v: QuickEventValues) => {
    setFormError(null);
    setSubmitting(true);
    try {
      await create.mutateAsync({ ...v, time: v.time || undefined, detail: v.detail || undefined });
      toast({ kind: 'success', title: 'Appointment scheduled', description: `${v.title} · ${v.clientName}` });
      onDone();
    } catch (e) {
      if (!applyServerErrors(e, setError)) setFormError(userMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form id={FORM_ID} onSubmit={handleSubmit(onSubmit)} className="grid gap-4 sm:grid-cols-2" noValidate>
      <FormAlert message={formError} />
      <Field label="Type" htmlFor="type" required>
        <Select id="type" {...register('type')}>
          {APPOINTMENT_TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </Select>
      </Field>
      <Field label="Date" htmlFor="date" required error={errors.date?.message}>
        <Input id="date" type="date" min={dayOffset(0)} error={errors.date?.message} {...register('date')} />
      </Field>
      <Field label="Time" htmlFor="evTime" hint="Optional" error={errors.time?.message}>
        <Input id="evTime" type="time" error={errors.time?.message} {...register('time')} />
      </Field>
      <div className="sm:col-span-2">
        <Field label="Client" htmlFor="evClient" required error={errors.clientName?.message}>
          <Input id="evClient" placeholder="Client name" error={errors.clientName?.message} {...register('clientName')} />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <Field label="Title" htmlFor="evTitle" required error={errors.title?.message}>
          <Input id="evTitle" placeholder="e.g. Retirement planning consult" error={errors.title?.message} {...register('title')} />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <Field label="Notes" htmlFor="detail" hint="Location, product, or agenda (optional)" error={errors.detail?.message}>
          <Textarea id="detail" rows={2} error={errors.detail?.message} {...register('detail')} />
        </Field>
      </div>
    </form>
  );
}
