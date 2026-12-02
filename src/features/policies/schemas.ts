// Policy form validation (BR-POL-02, BR-POL-07). The server re-validates the same rules.
// Includes the optional fields of the insurer's Policy Information Report (plan details, funds, values).
import { z } from 'zod';
import type { PolicyDetail, PolicyInput } from '@/types/policies';
import { daysFromToday, isValidISODate } from '@/lib/manila';
import { centsToPesos, pesosToCents } from '@/lib/money';
import { POLICY_NUMBER_RE, normalizePolicyNumber } from '@/lib/policyRules';

export const MAX_BENEFICIARIES = 10;
export const MAX_RIDERS = 15;
export const MAX_FUNDS = 10;

const relationship = z.enum(['spouse', 'child', 'parent', 'sibling', 'other']);
const premiumStatus = z.enum(['premium_paying', 'fully_paid', 'premium_holiday', 'waived']);
const policyStatus = z.enum(['pending', 'in_force', 'lapsed', 'reinstated', 'surrendered', 'matured', 'cancelled', 'declined']);

const beneficiarySchema = z.object({
  name: z.string().trim(),
  relationship,
  birthDate: z.string(),
  percent: z.string().trim(),
  designation: z.enum(['primary', 'secondary']),
  /** 'revocable' | 'irrevocable' (a select, kept as text in the form). */
  revocability: z.enum(['revocable', 'irrevocable']),
});

const riderSchema = z.object({
  code: z.string().trim().max(12, 'Up to 12 characters'),
  description: z.string().trim(),
  sumAssured: z.string().trim(),
  contractStatus: policyStatus,
  premiumStatus,
});

const fundSchema = z.object({
  fundName: z.string().trim(),
  unitBalance: z.string().trim(),
  unitPrice: z.string().trim(),
  priceDate: z.string(),
  fundValue: z.string().trim(),
});

/** A decimal like "18,439.75" → number; '' → undefined; anything else → NaN. */
export const toDecimal = (s: string): number | undefined => {
  const t = s.replace(/,/g, '').trim();
  if (!t) return undefined;
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
};

const optionalMoney = (v: string) => (v ? pesosToCents(v) ?? undefined : undefined);

export const policyFormSchema = z
  .object({
    ownerId: z.string().min(1, 'Choose the policy owner'),
    policyNumber: z.string().trim(),
    productName: z.string().trim().min(2, 'Enter the product name').max(80, 'Keep it under 80 characters'),
    productType: z.enum(['life', 'health', 'investment_linked', 'education', 'other']),
    planCode: z.string().trim().max(12, 'Up to 12 characters'),
    status: z.enum(['pending', 'in_force']),
    issueDate: z.string(),
    effectiveDate: z.string(),
    branchName: z.string().trim().max(100, 'Keep it under 100 characters'),
    currency: z.enum(['PHP', 'USD']),
    premium: z.string().trim(),
    mode: z.enum(['monthly', 'quarterly', 'semi_annual', 'annual', 'single']),
    paymentMethod: z.enum(['credit_card', 'auto_debit', 'bank_transfer', 'over_the_counter', 'gcash', 'token_payment', 'other']),
    premiumStatus,
    paidToDate: z.string(),
    singlePremium: z.string().trim(),
    sumAssured: z.string().trim(),
    netCashValue: z.string().trim(),
    accumulatedDividend: z.string().trim(),
    dividendOption: z.string().trim().max(40, 'Keep it under 40 characters'),
    nonForfeitureStatus: z.string().trim().max(40, 'Keep it under 40 characters'),
    valuesAsOf: z.string(),
    insuredSelf: z.boolean(),
    insuredName: z.string().trim(),
    insuredRelationship: relationship,
    insuredBirthDate: z.string(),
    riders: z.array(riderSchema).max(MAX_RIDERS, `At most ${MAX_RIDERS} riders`),
    funds: z.array(fundSchema).max(MAX_FUNDS, `At most ${MAX_FUNDS} funds`),
    beneficiaries: z.array(beneficiarySchema).max(MAX_BENEFICIARIES, `At most ${MAX_BENEFICIARIES} beneficiaries`),
  })
  .superRefine((v, ctx) => {
    const add = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
    const money = (path: (string | number)[], value: string, label: string) => {
      if (value && (pesosToCents(value) === null || (pesosToCents(value) ?? 0) < 0)) add(path, `Enter the ${label} as an amount`);
    };
    const date = (path: (string | number)[], value: string, opts: { past?: boolean } = {}) => {
      if (!value) return;
      if (!isValidISODate(value) || value < '1990-01-01') add(path, 'Enter a valid date');
      else if (opts.past && daysFromToday(value) > 0) add(path, 'Cannot be in the future');
    };

    if (!POLICY_NUMBER_RE.test(normalizePolicyNumber(v.policyNumber))) add(['policyNumber'], 'Use 4–20 letters, numbers or hyphens');

    if (!v.issueDate) add(['issueDate'], 'Enter the issue date');
    else if (!isValidISODate(v.issueDate)) add(['issueDate'], 'Enter a valid date');
    else if (v.issueDate < '1990-01-01') add(['issueDate'], 'Issue date looks wrong');
    else if (daysFromToday(v.issueDate) > 90) add(['issueDate'], 'Issue date cannot be more than 90 days ahead');
    date(['effectiveDate'], v.effectiveDate);
    date(['paidToDate'], v.paidToDate);
    date(['valuesAsOf'], v.valuesAsOf, { past: true });

    const premium = pesosToCents(v.premium);
    if (premium === null) add(['premium'], 'Enter the premium as an amount, e.g. 2,500.00');
    else if (premium < 100_00) add(['premium'], 'Premium must be at least ₱100');
    else if (premium > 10_000_000_00) add(['premium'], 'Premium looks too large — check the amount');

    money(['sumAssured'], v.sumAssured, 'sum assured');
    money(['singlePremium'], v.singlePremium, 'single premium');
    money(['netCashValue'], v.netCashValue, 'net cash value');
    money(['accumulatedDividend'], v.accumulatedDividend, 'accumulated dividend');

    if (!v.insuredSelf) {
      if (v.insuredName.length < 2) add(['insuredName'], 'Enter the insured person’s full name');
      if (v.insuredBirthDate && (!isValidISODate(v.insuredBirthDate) || daysFromToday(v.insuredBirthDate) >= 0)) add(['insuredBirthDate'], 'Birth date must be in the past');
    }

    v.riders.forEach((r, i) => {
      if (r.description.length < 2 || r.description.length > 80) add(['riders', i, 'description'], 'Enter the rider (2–80 characters)');
      money(['riders', i, 'sumAssured'], r.sumAssured, 'sum assured');
    });

    v.funds.forEach((f, i) => {
      if (f.fundName.length < 2 || f.fundName.length > 80) add(['funds', i, 'fundName'], 'Enter the fund name');
      const units = toDecimal(f.unitBalance);
      const price = toDecimal(f.unitPrice);
      if (Number.isNaN(units)) add(['funds', i, 'unitBalance'], 'Enter a number');
      if (Number.isNaN(price)) add(['funds', i, 'unitPrice'], 'Enter a number');
      money(['funds', i, 'fundValue'], f.fundValue, 'fund value');
      if (!f.fundValue && (units === undefined || price === undefined)) add(['funds', i, 'fundValue'], 'Enter the fund value, or the units and unit price');
      date(['funds', i, 'priceDate'], f.priceDate, { past: true });
    });

    // BR-POL-07: primary shares total exactly 100%; secondary shares, when any, also total 100%.
    const totals = { primary: 0, secondary: 0 };
    let sharesValid = true;
    v.beneficiaries.forEach((b, i) => {
      if (b.name.length < 2) add(['beneficiaries', i, 'name'], 'Enter the full name');
      const pct = Number(b.percent);
      if (!b.percent || !Number.isFinite(pct) || pct < 1 || pct > 100 || !Number.isInteger(pct)) {
        add(['beneficiaries', i, 'percent'], 'Whole number from 1 to 100');
        sharesValid = false;
      } else totals[b.designation] += pct;
      if (b.birthDate && (!isValidISODate(b.birthDate) || daysFromToday(b.birthDate) > 0)) add(['beneficiaries', i, 'birthDate'], 'Enter a valid date');
    });
    if (v.beneficiaries.length && sharesValid) {
      const hasPrimary = v.beneficiaries.some((b) => b.designation === 'primary');
      const hasSecondary = v.beneficiaries.some((b) => b.designation === 'secondary');
      if (!hasPrimary) add(['beneficiaries'], 'Add at least one primary beneficiary');
      else if (totals.primary !== 100) add(['beneficiaries'], `${hasSecondary ? 'Primary shares' : 'Shares'} total ${totals.primary}%. They must total exactly 100%`);
      else if (hasSecondary && totals.secondary !== 100) add(['beneficiaries'], `Secondary shares total ${totals.secondary}%. They must total exactly 100%`);
    }
  });

export type PolicyFormValues = z.infer<typeof policyFormSchema>;
export type RiderFormValues = PolicyFormValues['riders'][number];
export type FundFormValues = PolicyFormValues['funds'][number];
export type BeneficiaryFormValues = PolicyFormValues['beneficiaries'][number];

export const emptyRider = (): RiderFormValues => ({ code: '', description: '', sumAssured: '', contractStatus: 'in_force', premiumStatus: 'premium_paying' });
export const emptyFund = (): FundFormValues => ({ fundName: '', unitBalance: '', unitPrice: '', priceDate: '', fundValue: '' });
export const emptyBeneficiary = (first: boolean): BeneficiaryFormValues => ({ name: '', relationship: 'spouse', birthDate: '', percent: first ? '100' : '', designation: 'primary', revocability: 'revocable' });

export const emptyPolicyForm = (ownerId = ''): PolicyFormValues => ({
  ownerId,
  policyNumber: '',
  productName: '',
  productType: 'life',
  planCode: '',
  status: 'in_force',
  issueDate: '',
  effectiveDate: '',
  branchName: '',
  currency: 'PHP',
  premium: '',
  mode: 'monthly',
  paymentMethod: 'auto_debit',
  premiumStatus: 'premium_paying',
  paidToDate: '',
  singlePremium: '',
  sumAssured: '',
  netCashValue: '',
  accumulatedDividend: '',
  dividendOption: '',
  nonForfeitureStatus: '',
  valuesAsOf: '',
  insuredSelf: true,
  insuredName: '',
  insuredRelationship: 'spouse',
  insuredBirthDate: '',
  riders: [],
  funds: [],
  beneficiaries: [],
});

/** `ownerName` is used when the insured is the owner. */
export function toPolicyInput(v: PolicyFormValues, ownerName: string): PolicyInput {
  return {
    ownerId: v.ownerId,
    policyNumber: normalizePolicyNumber(v.policyNumber),
    productName: v.productName,
    productType: v.productType,
    status: v.status,
    issueDate: v.issueDate,
    premiumCents: pesosToCents(v.premium) ?? 0,
    mode: v.mode,
    paymentMethod: v.paymentMethod,
    sumAssuredCents: optionalMoney(v.sumAssured),
    insured: v.insuredSelf ? { name: ownerName, relationship: 'self' } : { name: v.insuredName, relationship: v.insuredRelationship, birthDate: v.insuredBirthDate || undefined },
    beneficiaries: v.beneficiaries.map((b) => ({ name: b.name, relationship: b.relationship, birthDate: b.birthDate || undefined, percent: Number(b.percent), designation: b.designation, irrevocable: b.revocability === 'irrevocable' })),
    planCode: v.planCode || undefined,
    effectiveDate: v.effectiveDate || undefined,
    branchName: v.branchName || undefined,
    currency: v.currency,
    premiumStatus: v.premiumStatus,
    nonForfeitureStatus: v.nonForfeitureStatus || undefined,
    dividendOption: v.dividendOption || undefined,
    accumulatedDividendCents: optionalMoney(v.accumulatedDividend),
    netCashValueCents: optionalMoney(v.netCashValue),
    paidToDate: v.paidToDate || undefined,
    singlePremiumCents: optionalMoney(v.singlePremium),
    valuesAsOf: v.valuesAsOf || undefined,
    riders: v.riders.map((r) => ({ code: r.code || undefined, description: r.description, sumAssuredCents: optionalMoney(r.sumAssured), contractStatus: r.contractStatus, premiumStatus: r.premiumStatus })),
    funds: v.funds.map((f) => ({ fundName: f.fundName, unitBalance: toDecimal(f.unitBalance), unitPrice: toDecimal(f.unitPrice), priceDate: f.priceDate || undefined, fundValueCents: optionalMoney(f.fundValue) })),
  };
}

const pesos = (cents?: number) => (cents === undefined || cents === null ? '' : centsToPesos(cents));

export function fromPolicyDetail(p: PolicyDetail): PolicyFormValues {
  const self = p.insured.relationship === 'self';
  return {
    ownerId: p.ownerId,
    policyNumber: p.policyNumber,
    productName: p.productName,
    productType: p.productType,
    planCode: p.planCode ?? '',
    status: p.status === 'pending' ? 'pending' : 'in_force',
    issueDate: p.issueDate,
    effectiveDate: p.effectiveDate ?? '',
    branchName: p.branchName ?? '',
    currency: p.currency ?? 'PHP',
    premium: centsToPesos(p.premiumCents),
    mode: p.mode,
    paymentMethod: p.paymentMethod,
    premiumStatus: p.premiumStatus ?? 'premium_paying',
    paidToDate: p.paidToDate ?? '',
    singlePremium: pesos(p.singlePremiumCents),
    sumAssured: p.sumAssuredCents ? centsToPesos(p.sumAssuredCents) : '',
    netCashValue: pesos(p.netCashValueCents),
    accumulatedDividend: pesos(p.accumulatedDividendCents),
    dividendOption: p.dividendOption ?? '',
    nonForfeitureStatus: p.nonForfeitureStatus ?? '',
    valuesAsOf: p.valuesAsOf ?? '',
    insuredSelf: self,
    insuredName: self ? '' : p.insured.name,
    insuredRelationship: self ? 'spouse' : (p.insured.relationship as Exclude<typeof p.insured.relationship, 'self'>),
    insuredBirthDate: p.insured.birthDate ?? '',
    riders: (p.riders ?? []).map((r) => ({ code: r.code ?? '', description: r.description, sumAssured: pesos(r.sumAssuredCents), contractStatus: r.contractStatus, premiumStatus: r.premiumStatus })),
    funds: (p.funds ?? []).map((f) => ({ fundName: f.fundName, unitBalance: f.unitBalance === undefined ? '' : String(f.unitBalance), unitPrice: f.unitPrice === undefined ? '' : String(f.unitPrice), priceDate: f.priceDate ?? '', fundValue: centsToPesos(f.fundValueCents) })),
    beneficiaries: p.beneficiaries.map((b) => ({ name: b.name, relationship: b.relationship, birthDate: b.birthDate ?? '', percent: String(b.percent), designation: b.designation ?? 'primary', revocability: b.irrevocable ? 'irrevocable' : 'revocable' })),
  };
}

export const statusChangeSchema = z.object({ reason: z.string().trim().max(300, 'Keep it under 300 characters') });
