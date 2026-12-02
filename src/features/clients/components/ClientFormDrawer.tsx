import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm, type FieldErrors, type UseFormRegisterReturn } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle } from 'lucide-react';
import { Drawer } from '@/components/ui/Drawer';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/FormField';
import { Checkbox } from '@/components/ui/Checkbox';
import { useToast } from '@/context/ToastContext';
import { applyServerErrors, isApiError, userMessage } from '@/services';
import { dayOffset } from '@/lib/manila';
import { clientSinceYears, firstIssueYear } from '@/lib/clientSince';
import { formatPhone } from '@/lib/phone';
import type { ClientDetail, ClientRow } from '@/types/clients';
import { useCreateClient, useUpdateClient } from '../hooks';
import { CIVIL_LABEL, SEX_LABEL, SOURCES, STATUS_LABEL } from '../constants';
import { clientFormSchema, emptyClientForm, fromClientDetail, toClientInput, type ClientFormValues } from '../schemas';

const FORM_ID = 'client-form';

/** Names for the "check these fields" message when a save is blocked. */
const FIELD_LABEL: Partial<Record<keyof ClientFormValues, string>> = {
  firstName: 'First name', lastName: 'Last name', middleName: 'Middle name', suffix: 'Suffix', birthDate: 'Birth date', sex: 'Sex', civilStatus: 'Civil status',
  phone: 'Mobile number', email: 'Email', line1: 'Address', city: 'City / municipality', province: 'Province', zip: 'ZIP code',
  mLine1: 'Mailing address', mCity: 'Mailing city', mProvince: 'Mailing province', mZip: 'Mailing ZIP code', occupation: 'Occupation', employer: 'Employer',
  status: 'Status', clientSinceYear: 'Issue year', source: 'Source', tags: 'Tags',
};

/** API validation keys that differ from this form's field names. */
const SERVER_FIELD: Record<string, keyof ClientFormValues> = {
  clientSince: 'clientSinceYear',
  'address.line1': 'line1',
  'address.zip': 'zip',
  'mailingAddress.line1': 'mLine1',
  'mailingAddress.zip': 'mZip',
};

interface Props {
  open: boolean;
  onClose: () => void;
  /** When given, the drawer edits this client; otherwise it creates one. */
  client?: ClientDetail;
  onSaved?: (id: string) => void;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-4">
      <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

export function ClientFormDrawer({ open, onClose, client, onSaved }: Props) {
  const editing = !!client;
  const toast = useToast();
  const create = useCreateClient();
  const update = useUpdateClient();
  const [formError, setFormError] = useState<string | null>(null);
  const [dupes, setDupes] = useState<ClientRow[] | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    getValues,
    watch,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<ClientFormValues>({ resolver: zodResolver(clientFormSchema), defaultValues: emptyClientForm });

  // Reset whenever the drawer opens (fresh form for "add", current values for "edit").
  useEffect(() => {
    if (open) {
      reset(client ? fromClientDetail(client) : emptyClientForm);
      setFormError(null);
      setDupes(null);
    }
  }, [open, client, reset]);

  const status = watch('status');
  const savedSince = watch('savedSince');
  // A source saved elsewhere (e.g. "Import" from a CSV import) stays selectable instead of showing as blank.
  const source = client?.source;
  const mailingSame = watch('mailingSame');
  const err = (k: keyof ClientFormValues) => errors[k]?.message;
  const reg = (k: keyof ClientFormValues): UseFormRegisterReturn => register(k);

  const save = async (values: ClientFormValues, allowDuplicate = false) => {
    setFormError(null);
    try {
      const input = toClientInput(values, client?.clientSince);
      const { id } = editing ? await update.mutateAsync({ id: client!.id, input }) : await create.mutateAsync({ input, allowDuplicate });
      toast({ kind: 'success', title: editing ? 'Client updated' : status === 'prospect' ? 'Prospect added' : 'Client added', description: `${values.firstName} ${values.lastName}` });
      onSaved?.(id);
      onClose();
    } catch (e) {
      if (isApiError(e) && e.code === 'duplicate') {
        setDupes(e.data as ClientRow[]);
        return;
      }
      // The API uses nested keys (`address.zip`) and `clientSince`; map them onto this form's fields.
      if (isApiError(e) && e.isValidation) {
        Object.entries(e.errors).forEach(([key, messages]) => {
          const field = SERVER_FIELD[key];
          if (field) setError(field, { type: 'server', message: messages[0] });
        });
      }
      if (!applyServerErrors(e, setError)) setFormError(userMessage(e));
    }
  };

  // A blocked save names the fields to fix (some sit further down the form), instead of silently doing nothing.
  const invalid = (errs: FieldErrors<ClientFormValues>) => {
    const names = (Object.keys(errs) as (keyof ClientFormValues)[]).map((k) => FIELD_LABEL[k] ?? k);
    setFormError(`Not saved yet. Please check: ${names.join(', ')}.`);
  };

  const close = () => {
    if (isDirty && !window.confirm('Discard your unsaved changes?')) return;
    onClose();
  };

  return (
    <Drawer
      open={open}
      onClose={close}
      width="lg"
      title={editing ? `Edit ${client!.fullName}` : 'Add client'}
      description={editing ? 'Update the client profile.' : 'Capture a new prospect or client.'}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} loading={isSubmitting}>
            {editing ? 'Save changes' : 'Save client'}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit((v) => save(v), invalid)} className="space-y-6" noValidate>
        {formError && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {formError}
          </p>
        )}

        {dupes && (
          <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4" /> Possible duplicate
            </p>
            <p className="mt-1">These existing records match the mobile number, email, or name and birth date you entered:</p>
            <ul className="mt-2 space-y-1">
              {dupes.map((d) => (
                <li key={d.id}>
                  <Link to={`/clients/${d.id}`} className="font-medium underline" onClick={onClose}>
                    {d.fullName}
                  </Link>{' '}
                  <span className="text-amber-800">· {formatPhone(d.phone)} · {d.email}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => setDupes(null)}>
                Review my entries
              </Button>
              <Button size="sm" onClick={() => void save(getValues(), true)}>
                Create anyway
              </Button>
            </div>
          </div>
        )}

        <Section title="Personal information">
          <Field label="First name" htmlFor="firstName" required error={err('firstName')}>
            <Input id="firstName" autoComplete="given-name" error={err('firstName')} {...reg('firstName')} />
          </Field>
          <Field label="Last name" htmlFor="lastName" required error={err('lastName')}>
            <Input id="lastName" autoComplete="family-name" error={err('lastName')} {...reg('lastName')} />
          </Field>
          <Field label="Middle name" htmlFor="middleName" error={err('middleName')}>
            <Input id="middleName" error={err('middleName')} {...reg('middleName')} />
          </Field>
          <Field label="Suffix" htmlFor="suffix" hint="Jr., Sr., III…" error={err('suffix')}>
            <Input id="suffix" error={err('suffix')} {...reg('suffix')} />
          </Field>
          <Field label="Birth date" htmlFor="birthDate" required={status !== 'prospect'} error={err('birthDate')} hint={status === 'prospect' ? 'Recommended — needed to send birthday greetings' : undefined}>
            <Input id="birthDate" type="date" max={dayOffset(-1)} error={err('birthDate')} {...reg('birthDate')} />
          </Field>
          <Field label="Sex" htmlFor="sex" error={err('sex')}>
            <Select id="sex" error={err('sex')} {...reg('sex')}>
              <option value="">Not stated</option>
              {Object.entries(SEX_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </Select>
          </Field>
          <Field label="Civil status" htmlFor="civilStatus" error={err('civilStatus')}>
            <Select id="civilStatus" error={err('civilStatus')} {...reg('civilStatus')}>
              <option value="">Not stated</option>
              {Object.entries(CIVIL_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </Select>
          </Field>
        </Section>

        <Section title="Contact information">
          <Field label="Mobile number" htmlFor="phone" error={err('phone')} hint="Mobile or email is required">
            <Input id="phone" inputMode="tel" placeholder="0917 123 4567" error={err('phone')} {...reg('phone')} />
          </Field>
          <Field label="Email" htmlFor="email" error={err('email')}>
            <Input id="email" type="email" autoComplete="email" error={err('email')} {...reg('email')} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Address" htmlFor="line1" error={err('line1')}>
              <Input id="line1" placeholder="House no., street, barangay" error={err('line1')} {...reg('line1')} />
            </Field>
          </div>
          <Field label="City / municipality" htmlFor="city" error={err('city')}>
            <Input id="city" error={err('city')} {...reg('city')} />
          </Field>
          <Field label="Province" htmlFor="province" error={err('province')}>
            <Input id="province" error={err('province')} {...reg('province')} />
          </Field>
          <Field label="ZIP code" htmlFor="zip" error={err('zip')}>
            <Input id="zip" inputMode="numeric" maxLength={4} error={err('zip')} {...reg('zip')} />
          </Field>
          <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
            <Checkbox {...register('mailingSame')} /> Mailing address is the same as the residence address
          </label>
          {!mailingSame && (
            <>
              <div className="sm:col-span-2">
                <Field label="Mailing address" htmlFor="mLine1" error={err('mLine1')}>
                  <Input id="mLine1" placeholder="House no., street, barangay" error={err('mLine1')} {...reg('mLine1')} />
                </Field>
              </div>
              <Field label="Mailing city / municipality" htmlFor="mCity" error={err('mCity')}>
                <Input id="mCity" error={err('mCity')} {...reg('mCity')} />
              </Field>
              <Field label="Mailing province" htmlFor="mProvince" error={err('mProvince')}>
                <Input id="mProvince" error={err('mProvince')} {...reg('mProvince')} />
              </Field>
              <Field label="Mailing ZIP code" htmlFor="mZip" error={err('mZip')}>
                <Input id="mZip" inputMode="numeric" maxLength={4} error={err('mZip')} {...reg('mZip')} />
              </Field>
            </>
          )}
        </Section>

        <Section title="Occupation">
          <Field label="Occupation" htmlFor="occupation" error={err('occupation')}>
            <Input id="occupation" error={err('occupation')} {...reg('occupation')} />
          </Field>
          <Field label="Employer" htmlFor="employer" error={err('employer')}>
            <Input id="employer" error={err('employer')} {...reg('employer')} />
          </Field>
        </Section>

        <Section title="Status">
          <Field label="Status" htmlFor="status" required error={err('status')} hint={status === 'orphaned' ? 'Inherited from an advisor who left; treated like an active client' : undefined}>
            <Select id="status" {...reg('status')}>
              {Object.entries(STATUS_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </Select>
          </Field>
          {status !== 'prospect' && (
            <Field label="Issue year" htmlFor="clientSinceYear" required error={err('clientSinceYear')} hint="Year their first policy was issued">
              <Select id="clientSinceYear" error={err('clientSinceYear')} {...reg('clientSinceYear')}>
                {clientSinceYears(undefined, firstIssueYear(status, savedSince)).map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Source" htmlFor="source" error={err('source')}>
            <Select id="source" error={err('source')} {...reg('source')}>
              <option value="">—</option>
              {(source && !SOURCES.includes(source) ? [...SOURCES, source] : SOURCES).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </Select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Tags" htmlFor="tags" hint="Separate with commas, e.g. VIP, Referral" error={err('tags')}>
              <Input id="tags" error={err('tags')} {...reg('tags')} />
            </Field>
          </div>
        </Section>
      </form>
    </Drawer>
  );
}
