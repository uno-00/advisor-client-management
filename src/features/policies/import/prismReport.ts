// Reads the text of a Pru Life UK "Policy Information Report" (PRISM) into structured fields.
// The report's values are drawn as shapes, so the text comes from OCR (see ocr.ts). OCR makes a few predictable
// mistakes (the ":" after a label read as i/f/#/1, "IN FORCE" read as "INFORCE", a decimal point dropped in a unit
// price), so every value is read defensively and anything uncertain is reported in `warnings` for the advisor to check.
// Pure functions: no I/O, fully unit-tested with made-up data.
import type { BeneficiaryDesignation, DependentRelationship, PaymentMethod, PaymentMode, PlanCurrency, PolicyStatus, PremiumPayingStatus, ProductType } from '@/types/domain';

export interface ReportName {
  /** As printed, e.g. "DELA CRUZ, JUAN SANTOS". */
  raw: string;
  firstName: string;
  middleName?: string;
  lastName: string;
  /** "Juan Santos Dela Cruz" */
  fullName: string;
}

export interface ReportRider {
  code?: string;
  description: string;
  sumAssuredCents?: number;
  contractStatus: PolicyStatus;
  premiumStatus: PremiumPayingStatus;
}

export interface ReportFund {
  fundName: string;
  unitBalance?: number;
  unitPrice?: number;
  priceDate?: string;
  fundValueCents?: number;
}

export interface ReportBeneficiary {
  name: ReportName;
  relationship: DependentRelationship;
  /** As printed, e.g. "BROTHER". */
  relationshipLabel: string;
  birthDate?: string;
  percent: number;
  designation: BeneficiaryDesignation;
  irrevocable: boolean;
  /** The designation code (e.g. "S-RE") could not be read: primary/secondary was worked out from the shares. */
  designationGuessed?: boolean;
}

export interface PolicyReport {
  policyNumber?: string;
  owner?: ReportName;
  insured?: ReportName;
  agentName?: string;
  contractStatus?: PolicyStatus;
  productName?: string;
  productType: ProductType;
  planCode?: string;
  branchName?: string;
  effectiveDate?: string;
  firstIssueDate?: string;
  currency: PlanCurrency;
  premiumStatus?: PremiumPayingStatus;
  sumAssuredCents?: number;
  nonForfeitureStatus?: string;
  dividendOption?: string;
  accumulatedDividendCents?: number;
  netCashValueCents?: number;
  mailingAddress?: string;
  residenceAddress?: string;
  paymentMethod?: PaymentMethod;
  /** As printed, e.g. "TOKEN PAYMENT" (kept when it maps to "other"). */
  paymentMethodLabel?: string;
  mode?: PaymentMode;
  paidToDate?: string;
  modalPremiumCents?: number;
  singlePremiumCents?: number;
  riders: ReportRider[];
  funds: ReportFund[];
  beneficiaries: ReportBeneficiary[];
  valuesAsOf?: string;
  /** Things the advisor should double-check before saving. */
  warnings: string[];
}

/* ------------------------------------------------------------------ small readers */

const MONTHS: Record<string, string> = { JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06', JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12' };
const LONG_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

const pad = (n: number | string) => String(n).padStart(2, '0');

/** "03/21/2020" (MM/DD/YYYY) → "2020-03-21". */
export function usDate(s: string | undefined): string | undefined {
  const m = s?.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return undefined;
  const [, mm, dd, yyyy] = m;
  if (Number(mm) < 1 || Number(mm) > 12 || Number(dd) < 1 || Number(dd) > 31) return undefined;
  return `${yyyy}-${pad(mm)}-${pad(dd)}`;
}

/** "20-OCT-1998" → "1998-10-20". */
export function dashDate(s: string | undefined): string | undefined {
  const m = s?.toUpperCase().match(/(\d{1,2})-([A-Z]{3})-(\d{4})/);
  if (!m || !MONTHS[m[2]]) return undefined;
  return `${m[3]}-${MONTHS[m[2]]}-${pad(m[1])}`;
}

/** "November 27, 2026" → "2026-11-27". */
export function longDate(s: string | undefined): string | undefined {
  const m = s?.match(/([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/);
  if (!m) return undefined;
  const month = LONG_MONTHS.indexOf(m[1].toLowerCase());
  return month < 0 ? undefined : `${m[3]}-${pad(month + 1)}-${pad(m[2])}`;
}

/** "2,500,000.00" → 250000000 centavos. Needs the two decimals, so a misread number is not silently accepted. */
export function moneyCents(s: string | undefined): number | undefined {
  const m = s?.match(/(\d{1,3}(?:,\d{3})*|\d+)\.(\d{2})(?!\d)/);
  if (!m) return undefined;
  return Number(m[1].replace(/,/g, '')) * 100 + Number(m[2]);
}

/** "18,439.75" → 18439.75 */
export function decimal(s: string | undefined): number | undefined {
  const t = s?.replace(/,/g, '').trim();
  return t && /^\d+(\.\d+)?$/.test(t) ? Number(t) : undefined;
}

const titleWord = (w: string) => w.toLowerCase().replace(/(^|[-'’])(\p{L})/gu, (_, p, c: string) => p + c.toUpperCase());
export const titleCase = (s: string) => s.trim().split(/\s+/).map(titleWord).join(' ');

/**
 * "DELA CRUZ, JUAN SANTOS" → last Dela Cruz, first Juan, middle Santos (Filipino order: the last given word is the middle name).
 * "REYES, MARIA LUISA GARCIA" → first "Maria Luisa", middle "Garcia". Without a comma, the last word is the surname.
 */
export function parseName(raw: string): ReportName | undefined {
  const clean = raw.replace(/[^\p{L}\p{M} ,.'’-]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return undefined;
  let last: string;
  let given: string[];
  if (clean.includes(',')) {
    const [l, ...rest] = clean.split(',');
    last = l.trim();
    given = rest.join(' ').trim().split(' ').filter(Boolean);
  } else {
    const words = clean.split(' ');
    last = words.pop() ?? '';
    given = words;
  }
  if (!last || given.length === 0) return undefined;
  const middle = given.length >= 2 ? given.pop() : undefined;
  const firstName = titleCase(given.join(' '));
  const lastName = titleCase(last);
  const middleName = middle ? titleCase(middle) : undefined;
  return { raw: clean, firstName, middleName, lastName, fullName: [firstName, middleName, lastName].filter(Boolean).join(' ') };
}

const squash = (s: string) => s.toUpperCase().replace(/[^A-Z]/g, '');

export function contractStatus(s: string | undefined): PolicyStatus | undefined {
  const k = squash(s ?? '');
  if (k.startsWith('INFORCE')) return 'in_force';
  if (k.startsWith('LAPSE')) return 'lapsed';
  if (k.startsWith('REINSTATE')) return 'reinstated';
  if (k.startsWith('SURRENDER')) return 'surrendered';
  if (k.startsWith('MATURE')) return 'matured';
  if (k.startsWith('CANCEL') || k.startsWith('TERMINAT')) return 'cancelled';
  if (k.startsWith('DECLINE')) return 'declined';
  if (k.startsWith('PENDING') || k.startsWith('PROPOSAL')) return 'pending';
  return undefined;
}

export function premiumStatus(s: string | undefined): PremiumPayingStatus | undefined {
  const k = squash(s ?? '');
  if (k.startsWith('PREMIUMPAY')) return 'premium_paying';
  if (k.startsWith('FULLYPAID') || k.startsWith('PAIDUP')) return 'fully_paid';
  if (k.includes('HOLIDAY')) return 'premium_holiday';
  if (k.includes('WAIVE')) return 'waived';
  return undefined;
}

export function billingMode(s: string | undefined): PaymentMode | undefined {
  const k = squash(s ?? '');
  if (k.startsWith('MONTH')) return 'monthly';
  if (k.startsWith('QUARTER')) return 'quarterly';
  if (k.startsWith('SEMI')) return 'semi_annual';
  if (k.startsWith('ANNUAL') || k.startsWith('YEAR')) return 'annual';
  if (k.startsWith('SINGLE')) return 'single';
  return undefined;
}

export function paymentMethod(s: string | undefined): PaymentMethod | undefined {
  const k = squash(s ?? '');
  if (!k) return undefined;
  if (k.includes('TOKEN')) return 'token_payment';
  if (k.includes('CREDITCARD') || k === 'CARD') return 'credit_card';
  if (k.includes('AUTODEBIT') || k.includes('ADA')) return 'auto_debit';
  if (k.includes('GCASH')) return 'gcash';
  if (k.includes('BANK') || k.includes('TRANSFER')) return 'bank_transfer';
  if (k.includes('OVERTHECOUNTER') || k.includes('OTC') || k.includes('CASH')) return 'over_the_counter';
  return 'other';
}

export function relationship(s: string): DependentRelationship {
  const k = squash(s);
  if (['BROTHER', 'SISTER', 'SIBLING'].some((x) => k.startsWith(x))) return 'sibling';
  if (['MOTHER', 'FATHER', 'PARENT'].some((x) => k.startsWith(x))) return 'parent';
  if (['SON', 'DAUGHTER', 'CHILD'].some((x) => k.startsWith(x))) return 'child';
  if (['SPOUSE', 'WIFE', 'HUSBAND'].some((x) => k.startsWith(x))) return 'spouse';
  return 'other';
}

export function productType(plan: string | undefined): ProductType {
  const k = squash(plan ?? '');
  if (k.includes('LINK') || k.includes('INVEST')) return 'investment_linked';
  if (k.includes('HEALTH') || k.includes('MEDIC') || k.includes('CRISIS')) return 'health';
  if (k.includes('EDU')) return 'education';
  return 'life';
}

/** "PRUlink" / OCR misreads like "PRUIlink" or "PRU1ink" → the brand as Pru Life UK writes it: "PRULink". */
export const fundName = (s: string) => s.trim().replace(/^PRU\s*[A-Za-z0-9]{0,2}\s*[LlIi1|]nk\b/i, 'PRULink').replace(/\s+/g, ' ');

/* ------------------------------------------------------------------ the report */

/** Label text as printed (OCR may change spacing, so labels are matched loosely). */
const LABELS = {
  policyNumber: 'POLICY NUMBER',
  owner: 'POLICY OWNER',
  insured: 'INSURED NAME',
  agent: 'AGENT NAME',
  effective: 'POLICY EFFECTIVE DATE',
  firstIssue: 'FIRST ISSUE DATE',
  nonForfeiture: 'NON-FORFEITURE STATUS',
  dividend: 'DIVIDEN[DT] OPTION',
  accumulated: 'ACCUMULATED DIVIDEND',
  mailing: 'MAILING ADDRESS',
  residence: 'RESIDENCE ADDRESS',
  contract: 'CONTRACT STATUS',
  plan: 'PLAN DESCRIPTION',
  branch: 'BRANCH NAME',
  currency: 'PLAN CURRENCY',
  premiumStatus: 'PREMIUM STATUS',
  sumAssured: 'SUM ASSURED',
  cashValue: 'NET CASH VALUE',
  method: 'PAYMENT METHOD',
  frequency: 'BILLING FREQUENCY',
  paidTo: 'PAID TO DATE',
  modal: 'MODAL PREMIUM',
  single: 'SINGLE PREMIUM',
} as const;

const labelRe = (label: string) => label.replace(/[ -]/g, '[\\s-]*');

/**
 * The value after `label` on the same line, up to the next column (3+ spaces) or the end. The ":" separator is
 * often misread as i, I, l, f, 1, #, ®, ¥, + or |; one such leading token is dropped.
 */
export function valueAfter(lines: string[], label: string): string | undefined {
  const re = new RegExp(`(?:^|\\s)${labelRe(label)}\\b\\s*(.*)$`, 'i');
  for (const line of lines) {
    const m = line.match(re);
    if (!m) continue;
    let rest = m[1];
    rest = rest.replace(/^(?:[:;.,|#®¥+*~=_!'"`]|[iIlf1](?=\s))\s*/, '');
    const value = rest.split(/\s{3,}/)[0]?.trim();
    if (value) return value;
  }
  return undefined;
}

const SECTION_END = /^(FUND TYPE|NAME\s|BENEFICIARY|DISPLAYED DATA|NOTE:|PLAN\s*\/\s*RIDER)/i;

/** Lines after the table header that matches `header`, until a line that starts another section. */
function tableRows(lines: string[], header: RegExp): string[] {
  const start = lines.findIndex((l) => header.test(l));
  if (start < 0) return [];
  const rows: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (SECTION_END.test(line.trim())) break;
    rows.push(line);
  }
  return rows;
}

const RIDER_ROW = /^\s*([A-Z0-9]{2,8})\s{2,}(.+?)\s{2,}((?:\d{1,3}(?:,\d{3})*|\d+)\.\d{2})\s{2,}(.+?)\s{2,}(.+?)\s*$/;
const FUND_ROW = /^\s*(.+?)\s{2,}([\d,]+(?:\.\d+)?)\s{2,}([\d,]+(?:\.\d+)?)\s{2,}(\d{1,2}\/\d{1,2}\/\d{4})\s{2,}((?:\d{1,3}(?:,\d{3})*|\d+)\.\d{2})\s*$/;
// A beneficiary row: name, relationship, birth date, share (%), designation code. The share is optional (when OCR
// misses it the advisor types it in the preview), and so is the code (see beneficiaryCode).
const BEN_HEAD = /^\s*(.+?)\s{2,}([A-Za-z][A-Za-z -]*?)(?:\s{2,}(\d{1,2}-[A-Za-z]{3}-\d{4}))?(?:\s+([\d.]+)\s*%?)?\s*$/;

/**
 * The designation code at the end of a beneficiary row: P/S (primary/secondary) + RE/IR (revocable/irrevocable), e.g.
 * "S-RE". OCR often misreads it — S as 5, $, 8 or §; P as F; I as 1, l or |; E as F or 3; extra spaces — so those
 * are accepted too, and so are the words ("SECONDARY REVOCABLE").
 * Returns the row without the code, and the code when it was found.
 */
export function beneficiaryCode(row: string): { rest: string; designation?: BeneficiaryDesignation; irrevocable?: boolean } {
  const words = row.match(/\b(PRIMARY|SECONDARY)\b[\s,/-]*\b(REVOCABLE|IRREVOCABLE)\b\s*$/i);
  if (words) return { rest: row.slice(0, words.index), designation: words[1].toUpperCase() === 'SECONDARY' ? 'secondary' : 'primary', irrevocable: words[2].toUpperCase() === 'IRREVOCABLE' };
  const code = row.match(/(?:^|[\s%])([PFS5$8§])\s*[-–—~_=.:]?\s*(R\s?[EF3]|[I1l|!]\s?R)\s*$/i);
  // Unreadable: drop a short garbled tail where the code was (e.g. "~~"), so the rest of the row is still read.
  if (!code) return { rest: row.replace(/\s{2,}[^\s\d%]{1,5}\s*$/, '') };
  const rest = row.slice(0, code.index! + (code[0].startsWith('%') ? 1 : 0));
  return { rest, designation: /[PF]/i.test(code[1]) ? 'primary' : 'secondary', irrevocable: /^[I1l|!]/i.test(code[2]) };
}

/**
 * @param lineFields more accurate readings of some free-text fields (owner, insured, plan, branch, addresses), keyed by
 *   their label, from the line-by-line OCR re-read. They win over the same value found in the page text.
 */
export function parsePolicyReport(text: string, lineFields: Partial<Record<string, string>> = {}): PolicyReport {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\t/g, '    ')).filter((l) => l.trim());
  const v = (label: string) => lineFields[label]?.trim() || valueAfter(lines, label);
  const warnings: string[] = [];

  const policyNumber = v(LABELS.policyNumber)?.match(/[A-Z0-9-]{4,20}/i)?.[0]?.toUpperCase();
  const owner = parseName(v(LABELS.owner) ?? '');
  const insured = parseName(v(LABELS.insured) ?? '');
  const productName = v(LABELS.plan);
  const contract = contractStatus(v(LABELS.contract));
  const currencyRaw = (v(LABELS.currency) ?? '').toUpperCase();

  // ---- Plan details: the base plan row and the riders
  const riders: ReportRider[] = [];
  let planCode: string | undefined;
  for (const row of tableRows(lines, /PLAN\s*\/\s*RIDER/i)) {
    const m = row.match(RIDER_ROW);
    if (!m) continue;
    const [, code, description, sum, cStatus, pStatus] = m;
    const isBase = riders.length === 0 && !planCode && (!!productName && squash(description) === squash(productName));
    if (isBase || (riders.length === 0 && !planCode && productName === undefined)) {
      planCode = code.toUpperCase();
      continue;
    }
    riders.push({
      code: code.toUpperCase(),
      description: description.trim(),
      sumAssuredCents: moneyCents(sum),
      contractStatus: contractStatus(cStatus) ?? 'in_force',
      premiumStatus: premiumStatus(pStatus) ?? 'premium_paying',
    });
  }

  // ---- Fund details (a unit price that doesn't fit the fund value is corrected and flagged)
  const funds: ReportFund[] = [];
  for (const row of tableRows(lines, /FUND\s+TYPE/i)) {
    const m = row.match(FUND_ROW);
    if (!m) continue;
    const [, name, units, price, date, value] = m;
    const fund: ReportFund = { fundName: fundName(name), unitBalance: decimal(units), unitPrice: decimal(price), priceDate: usDate(date), fundValueCents: moneyCents(value) };
    if (fund.unitBalance && fund.fundValueCents) {
      const expected = fund.fundValueCents / 100 / fund.unitBalance;
      if (!fund.unitPrice || Math.abs(fund.unitPrice - expected) / expected > 0.02) {
        const fixed = Math.round(expected * 100) / 100;
        warnings.push(`Unit price of ${fund.fundName} was read as ${price}; corrected to ${fixed.toFixed(2)} (fund value ÷ units). Please check.`);
        fund.unitPrice = fixed;
      }
    }
    funds.push(fund);
  }

  // ---- Beneficiaries
  const beneficiaries: ReportBeneficiary[] = [];
  for (const row of tableRows(lines, /\bNAME\b.*\bRELATIONSHIP\b/i)) {
    const { rest, designation, irrevocable } = beneficiaryCode(row);
    const m = rest.match(BEN_HEAD);
    if (!m) continue;
    const [, rawName, rel, bdate, pct] = m;
    // Without a readable code, only a row that has a birth date or a share is taken as a beneficiary (not stray text).
    if (!designation && !bdate && !pct) continue;
    const name = parseName(rawName);
    if (!name) continue;
    beneficiaries.push({
      name,
      relationship: relationship(rel),
      relationshipLabel: titleCase(rel),
      birthDate: dashDate(bdate),
      // 0 = not read (missing, or not a share from 1 to 100): the advisor enters it in the preview.
      percent: pct && Number(pct) >= 1 && Number(pct) <= 100 ? Math.round(Number(pct)) : 0,
      designation: designation ?? 'primary',
      irrevocable: irrevocable ?? false,
      designationGuessed: !designation || undefined,
    });
  }
  // A code that could not be read: the report lists primary beneficiaries first, so once their shares reach 100% the
  // rest are secondary. Revocable is assumed (the usual case). The advisor checks it in the preview.
  let primaryTotal = 0;
  for (const b of beneficiaries) {
    if (b.designationGuessed) b.designation = primaryTotal >= 100 ? 'secondary' : 'primary';
    if (b.designation === 'primary') primaryTotal += b.percent;
  }

  const asOfLine = lines.find((l) => /DISPLAYED DATA ARE AS OF/i.test(l));
  const methodLabel = v(LABELS.method);

  const report: PolicyReport = {
    policyNumber,
    owner,
    insured,
    agentName: v(LABELS.agent),
    contractStatus: contract,
    productName: productName ? productName.replace(/\s+/g, ' ').trim() : undefined,
    productType: productType(productName),
    planCode,
    branchName: v(LABELS.branch),
    effectiveDate: usDate(v(LABELS.effective)),
    firstIssueDate: usDate(v(LABELS.firstIssue)),
    currency: currencyRaw.includes('USD') ? 'USD' : 'PHP',
    premiumStatus: premiumStatus(v(LABELS.premiumStatus)),
    sumAssuredCents: moneyCents(v(LABELS.sumAssured)),
    nonForfeitureStatus: v(LABELS.nonForfeiture),
    dividendOption: v(LABELS.dividend),
    accumulatedDividendCents: moneyCents(v(LABELS.accumulated)),
    netCashValueCents: moneyCents(v(LABELS.cashValue)),
    mailingAddress: v(LABELS.mailing),
    residenceAddress: v(LABELS.residence),
    paymentMethod: paymentMethod(methodLabel),
    paymentMethodLabel: methodLabel,
    mode: billingMode(v(LABELS.frequency)),
    paidToDate: usDate(v(LABELS.paidTo)),
    modalPremiumCents: moneyCents(v(LABELS.modal)),
    singlePremiumCents: moneyCents(v(LABELS.single)),
    riders,
    funds,
    beneficiaries,
    valuesAsOf: longDate(asOfLine?.replace(/.*AS OF/i, '')),
    warnings,
  };

  // ---- What could not be read: the advisor fills these in the preview.
  const missing: [unknown, string][] = [
    [report.policyNumber, 'policy number'],
    [report.owner, 'policy owner'],
    [report.productName, 'plan description'],
    [report.firstIssueDate, 'first issue date'],
    [report.modalPremiumCents, 'modal premium'],
    [report.mode, 'billing frequency'],
    [report.contractStatus, 'contract status'],
  ];
  missing.filter(([val]) => val === undefined).forEach(([, label]) => warnings.push(`Could not read the ${label}. Please enter it.`));
  const benTotal = beneficiaries.filter((b) => b.designation === 'primary').reduce((s, b) => s + b.percent, 0);
  const unread = beneficiaries.filter((b) => !b.percent).length;
  const guessed = beneficiaries.filter((b) => b.designationGuessed);
  if (guessed.length) warnings.push(`The designation (primary/secondary, revocable/irrevocable) of ${guessed.map((b) => b.name.fullName).join(', ')} could not be read. It was set to ${guessed.map((b) => `${b.designation === 'secondary' ? 'Secondary' : 'Primary'} · Revocable`).join(', ')}; please check it below.`);
  if (unread) warnings.push(`The share (%) of ${unread === 1 ? 'one beneficiary' : `${unread} beneficiaries`} could not be read. Please enter it below.`);
  else if (beneficiaries.length && benTotal !== 100) warnings.push(`Primary beneficiary shares add up to ${benTotal}%, not 100%. Please check the shares below.`);
  return report;
}
