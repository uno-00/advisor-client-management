// Turns what was read from a Policy Information Report (plus the advisor's corrections in the preview) into the
// payload for api.policies.importReport. Pure, so it is unit-tested.
import type { ImportReportClient, ImportReportInput } from '@/types/policies';
import type { BeneficiaryDesignation, PaymentMethod, PaymentMode, PolicyStatus, ProductType } from '@/types/domain';
import { pesosToCents } from '@/lib/money';
import { daysFromToday } from '@/lib/manila';
import type { PolicyReport } from './prismReport';

/** The fields the advisor can correct in the preview (everything else is taken from the report as read). */
export interface ImportEdits {
  policyNumber: string;
  productName: string;
  productType: ProductType;
  status: PolicyStatus | '';
  issueDate: string;
  modalPremium: string;
  mode: PaymentMode | '';
  paymentMethod: PaymentMethod;
  /** Policy Delivery (After Sales): 'delivered' for an older policy (the default when issued over 60 days ago). */
  delivery: 'delivered' | 'for_delivery';
  /** Beneficiary shares (%), one per beneficiary on the report, in order. OCR often misses them, so they are editable. */
  beneficiaryPercents: string[];
  /** Primary or secondary, one per beneficiary (the "P"/"S" of the code, e.g. "S-RE"), correctable in the preview. */
  beneficiaryDesignations: BeneficiaryDesignation[];
  /** Irrevocable (IR) or revocable (RE), one per beneficiary, correctable in the preview. */
  beneficiaryIrrevocable: boolean[];
  /** '' = create a new client from `client`. */
  clientId: string;
  client: Required<Pick<ImportReportClient, 'firstName' | 'lastName'>> & { middleName: string; birthDate: string; phone: string; email: string; address: string; mailingAddress: string };
}

export function initialEdits(r: PolicyReport, clientId = ''): ImportEdits {
  const issued = r.firstIssueDate ?? r.effectiveDate;
  return {
    policyNumber: r.policyNumber ?? '',
    productName: r.productName ? toTitle(r.productName) : '',
    productType: r.productType,
    status: r.contractStatus ?? '',
    issueDate: r.firstIssueDate ?? r.effectiveDate ?? '',
    modalPremium: r.modalPremiumCents !== undefined ? (r.modalPremiumCents / 100).toFixed(2) : '',
    mode: r.mode ?? '',
    paymentMethod: r.paymentMethod ?? 'other',
    delivery: issued && daysFromToday(issued) < -60 ? 'delivered' : 'for_delivery',
    beneficiaryPercents: r.beneficiaries.map((b) => (b.percent ? String(b.percent) : '')),
    beneficiaryDesignations: r.beneficiaries.map((b) => b.designation),
    beneficiaryIrrevocable: r.beneficiaries.map((b) => b.irrevocable),
    clientId,
    client: {
      firstName: r.owner?.firstName ?? '',
      middleName: r.owner?.middleName ?? '',
      lastName: r.owner?.lastName ?? '',
      birthDate: '',
      phone: '',
      email: '',
      address: r.residenceAddress ? toTitle(r.residenceAddress) : '',
      mailingAddress: r.mailingAddress ? toTitle(r.mailingAddress) : '',
    },
  };
}

/**
 * Which Regular Premium Allocation Schedule the server will use for this plan (same matching as the Laravel
 * FundProjectionService). Shown in the preview so the advisor sees it before saving.
 */
export function allocationPlan(productName: string | undefined): { plan: string; recognized: true } | { plan: null; recognized: false; eliteWithoutTerm: boolean } {
  const n = productName ?? '';
  if (/assurance\s*account\s*plus|\bpaa\s*(?:\+|plus\b)/i.test(n)) return { plan: 'PRULink Assurance Account Plus', recognized: true };
  for (const term of [15, 10, 7, 5]) if (new RegExp(`elite[^0-9]*${term}(?![0-9])`, 'i').test(n)) return { plan: `PRULink Elite ${term}`, recognized: true };
  return { plan: null, recognized: false, eliteWithoutTerm: /elite/i.test(n) };
}

/** Abbreviations that stay in capitals when the report's upper-case text is turned into normal case. */
const KEEP_UPPER = new Set(['LIA', 'PHP', 'USD', 'TPD', 'ADB', 'NCR', 'BGC', 'LLC', 'OPC', 'BPO', 'PH', 'II', 'III', 'IV']);

/** Pru Life UK brand spellings: "PRULINK" → "PRULink". */
const BRAND: Record<string, string> = { PRULINK: 'PRULink', PRULIFE: 'PRULife', PRUHEALTH: 'PRUHealth', PRUMILLION: 'PRUMillion', PRULOVE: 'PRULove' };

/** "PRULINK ASSURANCE ACCOUNT PLUS" → "PRULink Assurance Account Plus"; keeps abbreviations like "LIA" in capitals. */
export function toTitle(s: string): string {
  return s
    .trim()
    .split(/\s+/)
    .map((w) => {
      const bare = w.replace(/[.,]/g, '').toUpperCase();
      if (BRAND[bare]) return w.toUpperCase().replace(bare, BRAND[bare]);
      return KEEP_UPPER.has(bare) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    })
    .join(' ');
}

/** Problems that block saving (shown next to the Save button). `r`: the report, for the beneficiary shares. */
export function blockingIssues(e: ImportEdits, r?: Pick<PolicyReport, 'beneficiaries'>): string[] {
  const out: string[] = [];
  if (!/^[A-Z0-9][A-Z0-9-]{3,19}$/i.test(e.policyNumber.trim())) out.push('Enter the policy number (4–20 letters or numbers).');
  if (e.productName.trim().length < 2) out.push('Enter the plan description.');
  if (!e.status) out.push('Choose the contract status.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.issueDate)) out.push('Enter the first issue date.');
  const premium = pesosToCents(e.modalPremium);
  if (premium === null || premium < 100_00) out.push('Enter the modal premium (at least ₱100).');
  if (!e.mode) out.push('Choose the billing frequency.');
  if (!e.clientId && (!e.client.firstName.trim() || !e.client.lastName.trim())) out.push('Enter the client’s first and last name.');
  if (r?.beneficiaries.length) {
    const pcts = e.beneficiaryPercents.map((p) => Number(p.trim()));
    if (pcts.some((p, i) => !e.beneficiaryPercents[i]?.trim() || !Number.isInteger(p) || p < 1 || p > 100)) out.push('Enter each beneficiary’s share (a whole number from 1 to 100).');
    else {
      const des = r.beneficiaries.map((b, i) => e.beneficiaryDesignations?.[i] ?? b.designation);
      const total = (d: BeneficiaryDesignation) => des.reduce((s, x, i) => s + (x === d ? pcts[i] : 0), 0);
      const hasSecondary = des.includes('secondary');
      if (hasSecondary && !des.includes('primary')) out.push('Secondary beneficiaries need at least one primary beneficiary.');
      if (des.includes('primary') && total('primary') !== 100) out.push(`${hasSecondary ? 'Primary beneficiary shares' : 'Beneficiary shares'} total ${total('primary')}%. They must total exactly 100%.`);
      if (hasSecondary && total('secondary') !== 100) out.push(`Secondary beneficiary shares total ${total('secondary')}%. They must total exactly 100%.`);
    }
  }
  return out;
}

export function toImportInput(r: PolicyReport, e: ImportEdits): ImportReportInput {
  const ownerName = e.clientId ? undefined : [e.client.firstName, e.client.middleName, e.client.lastName].filter((x) => x.trim()).join(' ');
  const insuredIsOwner = !r.insured || !r.owner || r.insured.raw === r.owner.raw;
  return {
    clientId: e.clientId || undefined,
    delivery: e.delivery,
    client: e.clientId
      ? { firstName: e.client.firstName, lastName: e.client.lastName, address: e.client.address || undefined, mailingAddress: e.client.mailingAddress || undefined }
      : {
          firstName: e.client.firstName.trim(),
          middleName: e.client.middleName.trim() || undefined,
          lastName: e.client.lastName.trim(),
          birthDate: e.client.birthDate || undefined,
          phone: e.client.phone.trim() || undefined,
          email: e.client.email.trim() || undefined,
          address: e.client.address.trim() || undefined,
          mailingAddress: e.client.mailingAddress.trim() || undefined,
        },
    policy: {
      policyNumber: e.policyNumber.trim().toUpperCase(),
      productName: e.productName.trim(),
      productType: e.productType,
      status: e.status as PolicyStatus,
      issueDate: e.issueDate,
      premiumCents: pesosToCents(e.modalPremium) ?? 0,
      mode: e.mode as PaymentMode,
      paymentMethod: e.paymentMethod,
      sumAssuredCents: r.sumAssuredCents,
      insured: insuredIsOwner ? { name: ownerName || r.owner?.fullName || '', relationship: 'self' } : { name: r.insured!.fullName, relationship: 'other' },
      beneficiaries: r.beneficiaries.map((b, i) => ({ name: b.name.fullName, relationship: b.relationship, birthDate: b.birthDate, percent: Number(e.beneficiaryPercents[i]) || b.percent, designation: e.beneficiaryDesignations?.[i] ?? b.designation, irrevocable: e.beneficiaryIrrevocable?.[i] ?? b.irrevocable })),
      planCode: r.planCode,
      effectiveDate: r.effectiveDate,
      branchName: r.branchName ? toTitle(r.branchName) : undefined,
      currency: r.currency,
      premiumStatus: r.premiumStatus,
      nonForfeitureStatus: r.nonForfeitureStatus,
      dividendOption: r.dividendOption,
      accumulatedDividendCents: r.accumulatedDividendCents,
      netCashValueCents: r.netCashValueCents,
      paidToDate: r.paidToDate,
      singlePremiumCents: r.singlePremiumCents,
      valuesAsOf: r.valuesAsOf,
      riders: r.riders.map((x) => ({ code: x.code, description: x.description, sumAssuredCents: x.sumAssuredCents, contractStatus: x.contractStatus, premiumStatus: x.premiumStatus })),
      funds: r.funds.map((f) => ({ fundName: f.fundName, unitBalance: f.unitBalance, unitPrice: f.unitPrice, priceDate: f.priceDate, fundValueCents: f.fundValueCents })),
    },
  };
}
