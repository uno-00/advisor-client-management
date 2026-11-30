import { useEffect, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Trash2 } from 'lucide-react';
import { Drawer } from '@/components/ui/Drawer';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Field, Input, Select } from '@/components/ui/FormField';
import { useToast } from '@/context/ToastContext';
import { isApiError, userMessage } from '@/services';
import { dayOffset } from '@/lib/manila';
import { formatPeso, pesosToCents } from '@/lib/money';
import { MODE_LABEL } from '@/lib/premiums';
import type { PolicyDetail } from '@/types/policies';
import { POLICY_STATUS_LABEL } from '@/types/dashboard';
import { RELATIONSHIP_LABEL } from '@/features/clients/constants';
import { useCreatePolicy, usePolicyOwners, useUpdatePolicy } from '../hooks';
import { DESIGNATION_LABEL, INSURED_LABEL, METHOD_LABEL, PREMIUM_PAYING_LABEL, PRODUCT_LABEL } from '../constants';
import {
  MAX_BENEFICIARIES,
  MAX_FUNDS,
  MAX_RIDERS,
  emptyBeneficiary,
  emptyFund,
  emptyPolicyForm,
  emptyRider,
  fromPolicyDetail,
  policyFormSchema,
  toDecimal,
  toPolicyInput,
  type PolicyFormValues,
} from '../schemas';

const FORM_ID = 'policy-form';

/** Server field names → form field names. */
const SERVER_FIELD: Record<string, string> = {
  premiumCents: 'premium',
  sumAssuredCents: 'sumAssured',
  singlePremiumCents: 'singlePremium',
  netCashValueCents: 'netCashValue',
  accumulatedDividendCents: 'accumulatedDividend',
  'insured.name': 'insuredName',
  'insured.birthDate': 'insuredBirthDate',
};
const serverField = (f: string) => SERVER_FIELD[f] ?? f.replace(/^riders\.(\d+)\.sumAssuredCents$/, 'riders.$1.sumAssured').replace(/^funds\.(\d+)\.fundValueCents$/, 'funds.$1.fundValue');

interface Props {
  open: boolean;
  onClose: () => void;
  /** When given, the drawer edits this policy; otherwise it registers a new one. */
  policy?: PolicyDetail;
  /** Pre-selects (and locks) the owner, e.g. when opened from a client profile. */
  ownerId?: string;
  onSaved?: (id: string) => void;
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-4">
      <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</legend>
      {hint && <p className="-mt-2 text-xs text-slate-500">{hint}</p>}
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function ListSection({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</legend>
      {hint && <p className="-mt-1 text-xs text-slate-500">{hint}</p>}
      {children}
    </fieldset>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="rounded-md p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer">
      <Trash2 className="h-4 w-4" />
    </button>
  );
}

const STATUS_OPTIONS = Object.entries(POLICY_STATUS_LABEL);
const PREMIUM_STATUS_OPTIONS = Object.entries(PREMIUM_PAYING_LABEL);

export function PolicyFormDrawer({ open, onClose, policy, ownerId, onSaved }: Props) {
  const editing = !!policy;
  const toast = useToast();
  const create = useCreatePolicy();
  const update = useUpdatePolicy();
  const { data: owners = [] } = usePolicyOwners();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    watch,
    control,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<PolicyFormValues>({ resolver: zodResolver(policyFormSchema), defaultValues: emptyPolicyForm(ownerId) });
  const bens = useFieldArray({ control, name: 'beneficiaries' });
  const riders = useFieldArray({ control, name: 'riders' });
  const funds = useFieldArray({ control, name: 'funds' });

  useEffect(() => {
    if (open) {
      reset(policy ? fromPolicyDetail(policy) : emptyPolicyForm(ownerId));
      setFormError(null);
    }
  }, [open, policy, ownerId, reset]);

  const insuredSelf = watch('insuredSelf');
  const selectedOwner = watch('ownerId');
  const beneficiaries = watch('beneficiaries');
  const fundValues = watch('funds');
  const totalOf = (d: 'primary' | 'secondary') => beneficiaries.filter((b) => b.designation === d).reduce((s, b) => s + (Number(b.percent) || 0), 0);
  const hasSecondary = beneficiaries.some((b) => b.designation === 'secondary');
  const ownerLocked = editing || !!ownerId;
  const err = (k: keyof PolicyFormValues) => (errors[k] as { message?: string } | undefined)?.message;
  const benErr = (i: number, k: 'name' | 'percent' | 'birthDate') => errors.beneficiaries?.[i]?.[k]?.message;
  const riderErr = (i: number, k: 'code' | 'description' | 'sumAssured') => errors.riders?.[i]?.[k]?.message;
  const fundErr = (i: number, k: 'fundName' | 'unitBalance' | 'unitPrice' | 'priceDate' | 'fundValue') => errors.funds?.[i]?.[k]?.message;
  const listErr = (k: 'beneficiaries' | 'riders' | 'funds') => errors[k]?.message ?? (errors[k] as { root?: { message?: string } } | undefined)?.root?.message;

  /** Units × unit price, shown as a hint when the fund value is left blank. */
  const computedValue = (i: number) => {
    const f = fundValues[i];
    if (!f || f.fundValue) return undefined;
    const units = toDecimal(f.unitBalance);
    const price = toDecimal(f.unitPrice);
    if (units === undefined || price === undefined || Number.isNaN(units) || Number.isNaN(price)) return undefined;
    return `Blank = units × price ≈ ${formatPeso(Math.round(units * price * 100))}`;
  };
  const fundTotal = fundValues.reduce((s, f) => {
    const v = f.fundValue ? pesosToCents(f.fundValue) : Math.round((toDecimal(f.unitBalance) ?? 0) * (toDecimal(f.unitPrice) ?? 0) * 100);
    return s + (Number.isFinite(v) && v ? v : 0);
  }, 0);

  const save = async (values: PolicyFormValues) => {
    setFormError(null);
    const ownerName = owners.find((o) => o.id === values.ownerId)?.name ?? policy?.ownerName ?? '';
    try {
      const input = toPolicyInput(values, ownerName);
      const { id } = editing ? await update.mutateAsync({ id: policy!.id, input }) : await create.mutateAsync(input);
      toast({ kind: 'success', title: editing ? 'Policy updated' : 'Policy registered', description: input.policyNumber });
      onSaved?.(id);
      onClose();
    } catch (e) {
      if (isApiError(e) && e.isValidation) {
        let shown = false;
        Object.entries(e.errors).forEach(([field, messages]) => {
          setError(serverField(field) as Parameters<typeof setError>[0], { type: 'server', message: messages[0] });
          shown = true;
        });
        if (shown) return;
      }
      setFormError(userMessage(e));
    }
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
      title={editing ? `Edit ${policy!.policyNumber}` : 'Register policy'}
      description={editing ? 'Update the policy record. Change its status from the policy page.' : 'Record a policy you have sold or are processing. You can copy the details from the Policy Information Report.'}
      footer={
        <>
          <Button variant="secondary" onClick={close}>Cancel</Button>
          <Button type="submit" form={FORM_ID} loading={isSubmitting}>{editing ? 'Save changes' : 'Save policy'}</Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit(save)} className="space-y-6" noValidate>
        {formError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}

        <Section title="Policy">
          <div className="sm:col-span-2">
            <Field label="Owner (client)" htmlFor="ownerId" required error={err('ownerId')} hint={ownerLocked ? undefined : 'Prospects must be converted to clients first'}>
              {ownerLocked ? (
                <Input id="ownerId" readOnly value={owners.find((o) => o.id === selectedOwner)?.name ?? policy?.ownerName ?? ''} />
              ) : (
                <Select id="ownerId" error={err('ownerId')} {...register('ownerId')}>
                  <option value="">Select a client…</option>
                  {owners.map((o) => (
                    <option key={o.id} value={o.id}>{o.name}</option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <Field label="Policy number" htmlFor="policyNumber" required error={err('policyNumber')} hint="Must be unique">
            <Input id="policyNumber" autoComplete="off" className="uppercase" error={err('policyNumber')} {...register('policyNumber')} />
          </Field>
          <Field label="Product name (plan description)" htmlFor="productName" required error={err('productName')}>
            <Input id="productName" placeholder="e.g. PRULink Assurance Account Plus" error={err('productName')} {...register('productName')} />
          </Field>
          <Field label="Product type" htmlFor="productType" required>
            <Select id="productType" {...register('productType')}>
              {Object.entries(PRODUCT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Plan code" htmlFor="planCode" error={err('planCode')} hint="Optional, e.g. PLPP">
            <Input id="planCode" className="uppercase" error={err('planCode')} {...register('planCode')} />
          </Field>
          <Field label="First issue date" htmlFor="issueDate" required error={err('issueDate')} hint="The policy anniversary follows this date">
            <Input id="issueDate" type="date" max={dayOffset(90)} error={err('issueDate')} {...register('issueDate')} />
          </Field>
          <Field label="Policy effective date" htmlFor="effectiveDate" error={err('effectiveDate')} hint="Optional; usually the same as the issue date">
            <Input id="effectiveDate" type="date" error={err('effectiveDate')} {...register('effectiveDate')} />
          </Field>
          <Field label="Branch name" htmlFor="branchName" error={err('branchName')} hint="Optional">
            <Input id="branchName" error={err('branchName')} {...register('branchName')} />
          </Field>
          <Field label="Plan currency" htmlFor="currency">
            <Select id="currency" {...register('currency')}>
              <option value="PHP">PHP</option>
              <option value="USD">USD</option>
            </Select>
          </Field>
          {!editing && (
            <Field label="Starting contract status" htmlFor="status" required>
              <Select id="status" {...register('status')}>
                <option value="in_force">In force</option>
                <option value="pending">Pending (not yet approved)</option>
              </Select>
            </Field>
          )}
        </Section>

        <Section title="Payment">
          <Field label="Modal premium (₱)" htmlFor="premium" required error={err('premium')} hint="Premium per payment">
            <Input id="premium" inputMode="decimal" placeholder="2,500.00" error={err('premium')} {...register('premium')} />
          </Field>
          <Field label="Billing frequency" htmlFor="mode" required>
            <Select id="mode" {...register('mode')}>
              {Object.entries(MODE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Payment method" htmlFor="paymentMethod" required>
            <Select id="paymentMethod" {...register('paymentMethod')}>
              {Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Premium status" htmlFor="premiumStatus">
            <Select id="premiumStatus" {...register('premiumStatus')}>
              {PREMIUM_STATUS_OPTIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Paid-to date" htmlFor="paidToDate" error={err('paidToDate')} hint="Optional, from the insurer's report">
            <Input id="paidToDate" type="date" error={err('paidToDate')} {...register('paidToDate')} />
          </Field>
          <Field label="Single premium (₱)" htmlFor="singlePremium" error={err('singlePremium')} hint="Optional">
            <Input id="singlePremium" inputMode="decimal" error={err('singlePremium')} {...register('singlePremium')} />
          </Field>
          <Field label="Sum assured (₱)" htmlFor="sumAssured" error={err('sumAssured')} hint="Of the base plan; optional">
            <Input id="sumAssured" inputMode="decimal" error={err('sumAssured')} {...register('sumAssured')} />
          </Field>
        </Section>

        <ListSection title="Riders" hint="Optional. The extra benefits under Plan details, e.g. Total & Permanent Disability. The base plan is the policy above.">
          {riders.fields.length === 0 && <p className="text-sm text-slate-500">No riders recorded.</p>}
          {riders.fields.map((f, i) => (
            <div key={f.id} className="space-y-3 rounded-xl border border-line p-3">
              <div className="grid gap-3 sm:grid-cols-[7rem_1fr_auto] sm:items-start">
                <Field label="Code" htmlFor={`rider-code-${i}`} error={riderErr(i, 'code')}>
                  <Input id={`rider-code-${i}`} className="uppercase" placeholder="PPTD" error={riderErr(i, 'code')} {...register(`riders.${i}.code`)} />
                </Field>
                <Field label="Description" htmlFor={`rider-desc-${i}`} error={riderErr(i, 'description')}>
                  <Input id={`rider-desc-${i}`} error={riderErr(i, 'description')} {...register(`riders.${i}.description`)} />
                </Field>
                <div className="sm:mt-6"><RemoveButton label={`Remove rider ${i + 1}`} onClick={() => riders.remove(i)} /></div>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Sum assured (₱)" htmlFor={`rider-sa-${i}`} error={riderErr(i, 'sumAssured')}>
                  <Input id={`rider-sa-${i}`} inputMode="decimal" error={riderErr(i, 'sumAssured')} {...register(`riders.${i}.sumAssured`)} />
                </Field>
                <Field label="Contract status" htmlFor={`rider-cs-${i}`}>
                  <Select id={`rider-cs-${i}`} {...register(`riders.${i}.contractStatus`)}>
                    {STATUS_OPTIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select>
                </Field>
                <Field label="Premium status" htmlFor={`rider-ps-${i}`}>
                  <Select id={`rider-ps-${i}`} {...register(`riders.${i}.premiumStatus`)}>
                    {PREMIUM_STATUS_OPTIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select>
                </Field>
              </div>
            </div>
          ))}
          {listErr('riders') && <p role="alert" className="text-xs text-red-600">{listErr('riders')}</p>}
          <Button type="button" size="sm" variant="secondary" leftIcon={<Plus className="h-4 w-4" />} disabled={riders.fields.length >= MAX_RIDERS} onClick={() => riders.append(emptyRider())}>
            Add rider
          </Button>
        </ListSection>

        <ListSection title="Fund details" hint="Optional, for investment-linked plans. Copy the funds from the report; update them whenever you get a new report.">
          {funds.fields.length === 0 && <p className="text-sm text-slate-500">No funds recorded.</p>}
          {funds.fields.map((f, i) => (
            <div key={f.id} className="space-y-3 rounded-xl border border-line p-3">
              <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-start">
                <Field label="Fund" htmlFor={`fund-name-${i}`} error={fundErr(i, 'fundName')}>
                  <Input id={`fund-name-${i}`} placeholder="e.g. PRULink Equity Fund" error={fundErr(i, 'fundName')} {...register(`funds.${i}.fundName`)} />
                </Field>
                <div className="sm:mt-6"><RemoveButton label={`Remove fund ${i + 1}`} onClick={() => funds.remove(i)} /></div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Unit balance" htmlFor={`fund-units-${i}`} error={fundErr(i, 'unitBalance')}>
                  <Input id={`fund-units-${i}`} inputMode="decimal" error={fundErr(i, 'unitBalance')} {...register(`funds.${i}.unitBalance`)} />
                </Field>
                <Field label="Unit price" htmlFor={`fund-price-${i}`} error={fundErr(i, 'unitPrice')}>
                  <Input id={`fund-price-${i}`} inputMode="decimal" error={fundErr(i, 'unitPrice')} {...register(`funds.${i}.unitPrice`)} />
                </Field>
                <Field label="Price date" htmlFor={`fund-date-${i}`} error={fundErr(i, 'priceDate')}>
                  <Input id={`fund-date-${i}`} type="date" max={dayOffset(0)} error={fundErr(i, 'priceDate')} {...register(`funds.${i}.priceDate`)} />
                </Field>
                <Field label="Fund value (₱)" htmlFor={`fund-value-${i}`} error={fundErr(i, 'fundValue')} hint={computedValue(i) ?? 'As shown on the report'}>
                  <Input id={`fund-value-${i}`} inputMode="decimal" error={fundErr(i, 'fundValue')} {...register(`funds.${i}.fundValue`)} />
                </Field>
              </div>
            </div>
          ))}
          {listErr('funds') && <p role="alert" className="text-xs text-red-600">{listErr('funds')}</p>}
          <div className="flex items-center justify-between">
            <Button type="button" size="sm" variant="secondary" leftIcon={<Plus className="h-4 w-4" />} disabled={funds.fields.length >= MAX_FUNDS} onClick={() => funds.append(emptyFund())}>
              Add fund
            </Button>
            {funds.fields.length > 0 && <span className="text-xs text-slate-500">Total fund value {formatPeso(fundTotal)}</span>}
          </div>
        </ListSection>

        <Section title="Values from the insurer's report" hint="Optional. Keep these as of the report date so it is clear how current they are.">
          <Field label="Net cash value (₱)" htmlFor="netCashValue" error={err('netCashValue')}>
            <Input id="netCashValue" inputMode="decimal" error={err('netCashValue')} {...register('netCashValue')} />
          </Field>
          <Field label="Accumulated dividend (₱)" htmlFor="accumulatedDividend" error={err('accumulatedDividend')}>
            <Input id="accumulatedDividend" inputMode="decimal" error={err('accumulatedDividend')} {...register('accumulatedDividend')} />
          </Field>
          <Field label="Dividend option" htmlFor="dividendOption" error={err('dividendOption')} hint="e.g. N/A">
            <Input id="dividendOption" error={err('dividendOption')} {...register('dividendOption')} />
          </Field>
          <Field label="Non-forfeiture status" htmlFor="nonForfeitureStatus" error={err('nonForfeitureStatus')} hint="e.g. N/A">
            <Input id="nonForfeitureStatus" error={err('nonForfeitureStatus')} {...register('nonForfeitureStatus')} />
          </Field>
          <Field label="Values as of" htmlFor="valuesAsOf" error={err('valuesAsOf')} hint="The report's “Displayed data are as of” date">
            <Input id="valuesAsOf" type="date" max={dayOffset(0)} error={err('valuesAsOf')} {...register('valuesAsOf')} />
          </Field>
        </Section>

        <Section title="Insured person">
          <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
            <Checkbox {...register('insuredSelf')} /> The owner is the insured
          </label>
          {!insuredSelf && (
            <>
              <Field label="Insured full name" htmlFor="insuredName" required error={err('insuredName')}>
                <Input id="insuredName" error={err('insuredName')} {...register('insuredName')} />
              </Field>
              <Field label="Relationship to owner" htmlFor="insuredRelationship">
                <Select id="insuredRelationship" {...register('insuredRelationship')}>
                  {Object.entries(INSURED_LABEL).filter(([k]) => k !== 'self').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
              </Field>
              <Field label="Insured birth date" htmlFor="insuredBirthDate" error={err('insuredBirthDate')}>
                <Input id="insuredBirthDate" type="date" max={dayOffset(-1)} error={err('insuredBirthDate')} {...register('insuredBirthDate')} />
              </Field>
            </>
          )}
        </Section>

        <ListSection title="Beneficiaries" hint="Primary shares total 100%. Secondary beneficiaries are optional; if you add any, their shares also total 100%.">
          {bens.fields.length === 0 && <p className="text-sm text-slate-500">No beneficiaries recorded. Add the people who would receive the benefit.</p>}
          {bens.fields.map((f, i) => (
            <div key={f.id} className="space-y-3 rounded-xl border border-line p-3">
              <div className="grid gap-3 sm:grid-cols-[1fr_9rem_auto] sm:items-start">
                <Field label="Full name" htmlFor={`ben-name-${i}`} error={benErr(i, 'name')}>
                  <Input id={`ben-name-${i}`} error={benErr(i, 'name')} {...register(`beneficiaries.${i}.name`)} />
                </Field>
                <Field label="Relationship" htmlFor={`ben-rel-${i}`}>
                  <Select id={`ben-rel-${i}`} {...register(`beneficiaries.${i}.relationship`)}>
                    {Object.entries(RELATIONSHIP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select>
                </Field>
                <div className="sm:mt-6"><RemoveButton label={`Remove beneficiary ${i + 1}`} onClick={() => bens.remove(i)} /></div>
              </div>
              <div className="grid gap-3 sm:grid-cols-4">
                <Field label="Birth date" htmlFor={`ben-bd-${i}`} error={benErr(i, 'birthDate')}>
                  <Input id={`ben-bd-${i}`} type="date" max={dayOffset(0)} error={benErr(i, 'birthDate')} {...register(`beneficiaries.${i}.birthDate`)} />
                </Field>
                <Field label="Share (%)" htmlFor={`ben-pct-${i}`} error={benErr(i, 'percent')}>
                  <Input id={`ben-pct-${i}`} inputMode="numeric" error={benErr(i, 'percent')} {...register(`beneficiaries.${i}.percent`)} />
                </Field>
                <Field label="Designation" htmlFor={`ben-des-${i}`}>
                  <Select id={`ben-des-${i}`} {...register(`beneficiaries.${i}.designation`)}>
                    {Object.entries(DESIGNATION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select>
                </Field>
                <Field label="Type" htmlFor={`ben-rev-${i}`}>
                  <Select id={`ben-rev-${i}`} {...register(`beneficiaries.${i}.revocability`)}>
                    <option value="revocable">Revocable</option>
                    <option value="irrevocable">Irrevocable</option>
                  </Select>
                </Field>
              </div>
            </div>
          ))}
          {listErr('beneficiaries') && <p role="alert" className="text-xs text-red-600">{listErr('beneficiaries')}</p>}
          <div className="flex items-center justify-between">
            <Button type="button" size="sm" variant="secondary" leftIcon={<Plus className="h-4 w-4" />} disabled={bens.fields.length >= MAX_BENEFICIARIES} onClick={() => bens.append(emptyBeneficiary(bens.fields.length === 0))}>
              Add beneficiary
            </Button>
            {bens.fields.length > 0 && (
              <span className="text-xs text-slate-500">
                <span className={totalOf('primary') === 100 ? 'text-emerald-600' : undefined}>Primary {totalOf('primary')}% of 100%</span>
                {hasSecondary && <span className={totalOf('secondary') === 100 ? 'text-emerald-600' : undefined}> · Secondary {totalOf('secondary')}% of 100%</span>}
              </span>
            )}
          </div>
        </ListSection>
      </form>
    </Drawer>
  );
}
