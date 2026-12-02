import { useEffect, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/FormField';
import { toFieldErrors } from '@/lib/formErrors';
import { userMessage } from '@/services';

export interface QuickField {
  name: string;
  label: string;
  type: 'text' | 'date' | 'time' | 'textarea' | 'select';
  required?: boolean;
  /** Minimum length for required text. */
  minLength?: number;
  maxLength?: number;
  min?: string;
  max?: string;
  hint?: string;
  options?: { value: string; label: string }[];
  initial?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  fields: QuickField[];
  submitLabel: string;
  danger?: boolean;
  /** Throwing an ApiError with validation errors shows them on the matching fields. */
  onSubmit: (values: Record<string, string>) => Promise<unknown>;
}

/** A small validated form in a modal, for one-step actions (schedule, complete, give a reason…). */
export function QuickFormModal({ open, onClose, title, description, fields, submitLabel, danger, onSubmit }: Props) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setValues(Object.fromEntries(fields.map((f) => [f.name, f.initial ?? f.options?.[0]?.value ?? ''])));
      setErrors({});
      setFormError(null);
    }
    // Reset only when the modal opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = async () => {
    const e: Record<string, string> = {};
    fields.forEach((f) => {
      const v = (values[f.name] ?? '').trim();
      if (f.required && !v) e[f.name] = `${f.label} is required`;
      else if (f.required && f.minLength && v.length < f.minLength) e[f.name] = `At least ${f.minLength} characters`;
    });
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setFormError(null);
    try {
      await onSubmit(values);
      onClose();
    } catch (err) {
      const fe = toFieldErrors(err);
      if (fe && Object.keys(fe).some((k) => fields.some((f) => f.name === k))) setErrors(fe);
      else setFormError(userMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={busy} onClick={() => void submit()}>{submitLabel}</Button>
        </>
      }
    >
      <form className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {formError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
        {fields.map((f) => {
          const id = `qf-${f.name}`;
          const common = { id, value: values[f.name] ?? '', error: errors[f.name], onChange: (ev: { target: { value: string } }) => setValues((v) => ({ ...v, [f.name]: ev.target.value })) };
          return (
            <Field key={f.name} label={f.label} htmlFor={id} required={f.required} error={errors[f.name]} hint={f.hint}>
              {f.type === 'textarea' ? (
                <Textarea rows={3} maxLength={f.maxLength} {...common} />
              ) : f.type === 'select' ? (
                <Select id={id} value={common.value} onChange={common.onChange}>
                  {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </Select>
              ) : (
                <Input type={f.type} min={f.min} max={f.max} maxLength={f.maxLength} {...common} />
              )}
            </Field>
          );
        })}
      </form>
    </Modal>
  );
}
