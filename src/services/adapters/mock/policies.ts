// Mock Policies API. Enforces the rules the Laravel services will: unique numbers (BR-POL-02), allowed status
// transitions with reasons (BR-POL-03), beneficiaries totalling 100% (BR-POL-07), and advisor-confirmed lapse (BR-SAFE-01).
import type { PoliciesApi } from '@/services/contracts';
import { ApiError } from '@/services/http/errors';
import type { PolicyDetail, PolicyInput, PolicyListParams, PolicyRow, PolicySortKey } from '@/types/policies';
import type { Client, Installment, Policy, PolicyHistoryEntry } from '@/types/domain';
import { addMonths, daysFromToday, isValidISODate, nextOccurrence, todayManila } from '@/lib/manila';
import { MODE_MONTHS, annualPremiumCents, owesPremiums, balanceCents, daysOverdue, installmentStatus, isOverdue, paidCents } from '@/lib/premiums';
import { ALLOWED_TRANSITIONS, POLICY_NUMBER_RE, REASON_REQUIRED, canTransition, isActivePolicy, isTerminalPolicy, normalizePolicyNumber } from '@/lib/policyRules';
import { validateUpload } from '@/lib/files';
import { uid } from '@/lib/utils';
import { POLICY_STATUS_LABEL } from '@/types/dashboard';
import { simulate } from './db';
import { fullName } from './selectors';
import { getState, pushActivity, type MockState } from './store';
import { ensureDelivery, markDeliveredOnImport } from './servicing';

const invalid = (errors: Record<string, string[]>) => new ApiError({ status: 422, code: 'validation_failed', message: 'The given data was invalid.', errors });
const notFound = () => new ApiError({ status: 404, code: 'not_found', message: 'Policy was not found.' });
const MAX_PREMIUM = 10_000_000_00;
const MAX_SUM_ASSURED = 1_000_000_000_00;
const MAX_BENEFICIARIES = 10;

function find(id: string): Policy {
  const p = getState().policies.find((x) => x.id === id);
  if (!p) throw notFound();
  return p;
}

const history = (kind: PolicyHistoryEntry['kind'], message: string, reason?: string): PolicyHistoryEntry => ({ id: uid('ph'), at: new Date().toISOString(), kind, message, reason });

function ownerOf(s: MockState, p: Policy) {
  return s.clients.find((c) => c.id === p.ownerId)!;
}

function nextDueOf(s: MockState, p: Policy): string | undefined {
  if (!isActivePolicy(p.status)) return undefined;
  return s.installments
    .filter((i) => i.policyId === p.id && !i.waived && balanceCents(i) > 0)
    .map((i) => i.dueDate)
    .sort()[0];
}

function toRow(s: MockState, p: Policy): PolicyRow {
  return {
    id: p.id,
    policyNumber: p.policyNumber,
    ownerId: p.ownerId,
    ownerName: fullName(ownerOf(s, p)),
    productName: p.productName,
    productType: p.productType,
    status: p.status,
    mode: p.mode,
    paymentMethod: p.paymentMethod,
    premiumCents: p.premiumCents,
    annualPremiumCents: annualPremiumCents(p.premiumCents, p.mode),
    issueDate: p.issueDate,
    nextDueDate: nextDueOf(s, p),
    overdueCount: isActivePolicy(p.status) ? s.installments.filter((i) => i.policyId === p.id && isOverdue(i)).length : 0,
  };
}

const SORTERS: Record<PolicySortKey, (a: PolicyRow, b: PolicyRow) => number> = {
  policyNumber: (a, b) => a.policyNumber.localeCompare(b.policyNumber),
  owner: (a, b) => a.ownerName.localeCompare(b.ownerName),
  product: (a, b) => a.productName.localeCompare(b.productName),
  status: (a, b) => a.status.localeCompare(b.status),
  premium: (a, b) => a.annualPremiumCents - b.annualPremiumCents,
  issueDate: (a, b) => a.issueDate.localeCompare(b.issueDate),
  nextDue: (a, b) => (a.nextDueDate ?? '9999').localeCompare(b.nextDueDate ?? '9999'),
};

function filtered(s: MockState, p: PolicyListParams): PolicyRow[] {
  const q = p.q?.trim().toLowerCase();
  const rows = s.policies
    .filter((x) => !p.ownerId || x.ownerId === p.ownerId)
    .filter((x) => !p.status || p.status === 'all' || x.status === p.status)
    .filter((x) => !p.productType || p.productType === 'all' || x.productType === p.productType)
    .filter((x) => !p.mode || p.mode === 'all' || x.mode === p.mode)
    .map((x) => toRow(s, x))
    .filter((r) => !q || `${r.policyNumber} ${r.productName} ${r.ownerName}`.toLowerCase().includes(q))
    .filter((r) => !p.overdueOnly || r.overdueCount > 0);
  const cmp = SORTERS[p.sort ?? 'issueDate'];
  const dir = (p.dir ?? 'desc') === 'desc' ? -1 : 1;
  return rows.sort((a, b) => cmp(a, b) * dir || a.policyNumber.localeCompare(b.policyNumber));
}

/** Server-side re-validation (never trust the form). */
function validate(s: MockState, input: PolicyInput, selfId?: string): Record<string, string[]> {
  const e: Record<string, string[]> = {};
  const add = (k: string, m: string) => (e[k] = [...(e[k] ?? []), m]);

  const owner = s.clients.find((c) => c.id === input.ownerId);
  if (!owner || owner.archivedAt) add('ownerId', 'Choose an existing client as the policy owner.');
  else if (owner.status === 'prospect') add('ownerId', 'Convert this prospect to a client before registering a policy.');

  const number = normalizePolicyNumber(input.policyNumber);
  if (!POLICY_NUMBER_RE.test(number)) add('policyNumber', 'Use 4–20 letters, numbers or hyphens.');
  else {
    const clash = s.policies.find((p) => p.id !== selfId && p.policyNumber.toUpperCase() === number);
    if (clash) add('policyNumber', `Policy number ${number} is already registered (${fullName(ownerOf(s, clash))}).`);
  }

  const product = input.productName.trim();
  if (product.length < 2 || product.length > 80) add('productName', 'Enter the product name (2–80 characters).');

  if (!isValidISODate(input.issueDate)) add('issueDate', 'Enter a valid issue date.');
  else if (input.issueDate < '1990-01-01') add('issueDate', 'Issue date looks wrong.');
  else if (daysFromToday(input.issueDate) > 90) add('issueDate', 'Issue date cannot be more than 90 days ahead.');

  if (!Number.isInteger(input.premiumCents) || input.premiumCents < 100_00) add('premiumCents', 'Premium must be at least ₱100.');
  else if (input.premiumCents > MAX_PREMIUM) add('premiumCents', 'Premium looks too large — check the amount.');

  if (input.sumAssuredCents !== undefined && (!Number.isInteger(input.sumAssuredCents) || input.sumAssuredCents < 0 || input.sumAssuredCents > MAX_SUM_ASSURED)) add('sumAssuredCents', 'Enter a valid sum assured.');

  const iname = input.insured.name.trim();
  if (iname.length < 2 || iname.length > 80) add('insured.name', 'Enter the insured person’s full name.');
  if (input.insured.birthDate && (!isValidISODate(input.insured.birthDate) || daysFromToday(input.insured.birthDate) >= 0)) add('insured.birthDate', 'Birth date must be a valid date in the past.');

  if (input.beneficiaries.length > MAX_BENEFICIARIES) add('beneficiaries', `At most ${MAX_BENEFICIARIES} beneficiaries.`);
  input.beneficiaries.forEach((b, i) => {
    if (b.name.trim().length < 2) add(`beneficiaries.${i}.name`, 'Enter the full name.');
    if (!Number.isFinite(b.percent) || b.percent < 1 || b.percent > 100) add(`beneficiaries.${i}.percent`, 'Share must be between 1 and 100%.');
    if (b.birthDate && (!isValidISODate(b.birthDate) || daysFromToday(b.birthDate) > 0)) add(`beneficiaries.${i}.birthDate`, 'Birth date must be a valid date, not in the future.');
  });
  if (input.beneficiaries.length) {
    const sum = (d: 'primary' | 'secondary') => input.beneficiaries.filter((b) => (b.designation ?? 'primary') === d).reduce((s, b) => s + (Number.isFinite(b.percent) ? b.percent : 0), 0);
    const hasPrimary = input.beneficiaries.some((b) => (b.designation ?? 'primary') === 'primary');
    const hasSecondary = input.beneficiaries.some((b) => b.designation === 'secondary');
    if (!hasPrimary) add('beneficiaries', 'Add at least one primary beneficiary.');
    else if (sum('primary') !== 100) add('beneficiaries', hasSecondary ? `Primary beneficiary shares total ${sum('primary')}%. They must total exactly 100%.` : `Beneficiary shares total ${sum('primary')}%. They must total exactly 100%.`);
    else if (hasSecondary && sum('secondary') !== 100) add('beneficiaries', `Secondary beneficiary shares total ${sum('secondary')}%. They must total exactly 100%.`);
  }
  (input.riders ?? []).forEach((r, i) => {
    if (r.description.trim().length < 2 || r.description.length > 80) add(`riders.${i}.description`, 'Enter the rider description (2–80 characters).');
  });
  (input.funds ?? []).forEach((f, i) => {
    if (f.fundName.trim().length < 2 || f.fundName.length > 80) add(`funds.${i}.fundName`, 'Enter the fund name (2–80 characters).');
    if (f.fundValueCents === undefined && (f.unitBalance === undefined || f.unitPrice === undefined)) add(`funds.${i}.fundValueCents`, 'Enter the fund value, or the units and unit price.');
  });
  return e;
}

/**
 * Rolling premium schedule (same rule as the Laravel PolicyService): ONE upcoming installment. An unpaid one stays as
 * overdue and the next is added after it. Installments before the schedule started are not back-filled.
 */
function generateInstallments(s: MockState, p: Policy) {
  if (!owesPremiums(p)) {
    // Fully paid, premium waived or single pay: unpaid installments with nothing recorded on them are removed.
    s.installments = s.installments.filter((i) => i.policyId !== p.id || i.waived || i.payments.length > 0);
    return;
  }
  const today = todayManila();
  const day = Math.min(Number(p.issueDate.slice(8)), 28);
  let due = `${p.issueDate.slice(0, 8)}${String(day).padStart(2, '0')}`;
  const step = MODE_MONTHS[p.mode];
  const mine = s.installments.filter((i) => i.policyId === p.id);
  const lastDue = mine.length ? mine.map((i) => i.dueDate).sort().at(-1)! : null;
  for (let no = 1; no <= 1200; no += 1) {
    const wanted = due >= today || (lastDue !== null && due > lastDue);
    if (wanted && !mine.some((i) => i.dueDate === due || i.installmentNo === no)) {
      const inst: Installment = { id: `i_${p.id}_${no}`, policyId: p.id, ownerId: p.ownerId, installmentNo: no, dueDate: due, amountCents: p.premiumCents, payments: [] };
      s.installments.push(inst);
    }
    if (due >= today) break;
    due = addMonths(due, step);
  }
}

function detail(s: MockState, p: Policy): PolicyDetail {
  const owner = ownerOf(s, p);
  const insts = s.installments.filter((i) => i.policyId === p.id).sort((a, b) => b.dueDate.localeCompare(a.dueDate));
  const occ = isActivePolicy(p.status) ? nextOccurrence(p.issueDate) : null;
  return {
    ...p,
    ownerName: fullName(owner),
    ownerStatus: owner.status,
    ownerPhone: owner.phone,
    ownerEmail: owner.email,
    annualPremiumCents: annualPremiumCents(p.premiumCents, p.mode),
    nextAnniversary: occ && occ.count >= 1 ? occ.date : undefined,
    yearsSinceIssue: Math.max(0, Math.floor(-daysFromToday(p.issueDate) / 365.25)),
    overdueCents: isActivePolicy(p.status) ? insts.filter(isOverdue).reduce((sum, i) => sum + balanceCents(i), 0) : 0,
    installments: insts.slice(0, 12).map((i) => ({
      id: i.id,
      installmentNo: i.installmentNo,
      dueDate: i.dueDate,
      amountCents: i.amountCents,
      paidCents: paidCents(i),
      balanceCents: balanceCents(i),
      status: installmentStatus(i),
      overdue: isOverdue(i),
      daysOverdue: daysOverdue(i),
    })),
    allowedStatuses: ALLOWED_TRANSITIONS[p.status],
    editable: !isTerminalPolicy(p.status),
    fundValueCents: (p.funds ?? []).reduce((s, f) => s + f.fundValueCents, 0),
  };
}

function apply(p: Policy, input: PolicyInput) {
  p.ownerId = input.ownerId;
  p.policyNumber = normalizePolicyNumber(input.policyNumber);
  p.productName = input.productName.trim();
  p.productType = input.productType;
  p.issueDate = input.issueDate;
  p.premiumCents = input.premiumCents;
  p.mode = input.mode;
  p.paymentMethod = input.paymentMethod;
  p.sumAssuredCents = input.sumAssuredCents || undefined;
  p.insured = { name: input.insured.name.trim(), relationship: input.insured.relationship, birthDate: input.insured.birthDate || undefined };
  p.beneficiaries = input.beneficiaries.map((b) => ({ id: uid('pb'), name: b.name.trim(), relationship: b.relationship, birthDate: b.birthDate || undefined, percent: b.percent, designation: b.designation ?? 'primary', irrevocable: !!b.irrevocable }));
  p.planCode = input.planCode?.trim().toUpperCase() || undefined;
  p.effectiveDate = input.effectiveDate || undefined;
  p.branchName = input.branchName?.trim() || undefined;
  p.currency = input.currency ?? 'PHP';
  p.premiumStatus = input.premiumStatus ?? 'premium_paying';
  p.nonForfeitureStatus = input.nonForfeitureStatus?.trim() || undefined;
  p.dividendOption = input.dividendOption?.trim() || undefined;
  p.accumulatedDividendCents = input.accumulatedDividendCents;
  p.netCashValueCents = input.netCashValueCents;
  p.paidToDate = input.paidToDate || undefined;
  p.singlePremiumCents = input.singlePremiumCents;
  p.valuesAsOf = input.valuesAsOf || undefined;
  p.riders = (input.riders ?? []).map((r) => ({ id: uid('pr'), code: r.code?.trim().toUpperCase() || undefined, description: r.description.trim(), sumAssuredCents: r.sumAssuredCents, contractStatus: r.contractStatus, premiumStatus: r.premiumStatus }));
  p.funds = (input.funds ?? []).map((f) => ({ id: uid('pf'), fundName: f.fundName.trim(), unitBalance: f.unitBalance, unitPrice: f.unitPrice, priceDate: f.priceDate || undefined, fundValueCents: f.fundValueCents ?? Math.round((f.unitBalance ?? 0) * (f.unitPrice ?? 0) * 100) }));
}

export const mockPolicies: PoliciesApi = {
  list: (params = {}) =>
    simulate(() => {
      const rows = filtered(getState(), params);
      const perPage = Math.min(100, Math.max(1, params.perPage ?? 25));
      const lastPage = Math.max(1, Math.ceil(rows.length / perPage));
      const page = Math.min(Math.max(1, params.page ?? 1), lastPage);
      return { data: rows.slice((page - 1) * perPage, page * perPage), meta: { page, perPage, total: rows.length, lastPage } };
    }, 300),

  listAll: (params = {}) => simulate(() => filtered(getState(), params), 300),

  get: (id) => simulate(() => detail(getState(), find(id)), 300),

  create: (input) =>
    simulate(() => {
      const s = getState();
      if (input.status !== 'pending' && input.status !== 'in_force') throw invalid({ status: ['A new policy starts as Pending or In force.'] });
      const errors = validate(s, input);
      if (Object.keys(errors).length) throw invalid(errors);
      const policy = { id: uid('p'), status: input.status, documents: [], history: [history('created', 'Policy registered')] } as unknown as Policy;
      apply(policy, input);
      s.policies.unshift(policy);
      // A client's issue year is their earliest policy: registering an older policy moves it back.
      const owner = ownerOf(s, policy);
      if (owner.status !== 'prospect' && policy.issueDate < owner.clientSince) owner.clientSince = policy.issueDate;
      if (isActivePolicy(policy.status)) {
        generateInstallments(s, policy);
        ensureDelivery(policy);
      }
      pushActivity('policy', `Policy registered for ${fullName(ownerOf(s, policy))}: ${policy.policyNumber}`, policy.ownerId);
      return { id: policy.id };
    }, 400),

  update: (id, input) =>
    simulate(() => {
      const s = getState();
      const p = find(id);
      if (isTerminalPolicy(p.status)) throw new ApiError({ status: 409, code: 'rule_violation', rule: 'BR-POL-03', message: `A ${POLICY_STATUS_LABEL[p.status].toLowerCase()} policy is closed and can no longer be edited.` });
      const errors = validate(s, input, id);
      if (Object.keys(errors).length) throw invalid(errors);
      const premiumChanged = p.premiumCents !== input.premiumCents || p.mode !== input.mode;
      apply(p, input);
      p.history.unshift(history('edited', premiumChanged ? 'Policy details updated (premium or payment mode changed)' : 'Policy details updated'));
      if (premiumChanged) {
        // Unpaid future installments follow the new premium; paid history is never rewritten.
        s.installments.filter((i) => i.policyId === id && paidCents(i) === 0 && daysFromToday(i.dueDate) >= 0).forEach((i) => (i.amountCents = p.premiumCents));
      }
      if (isActivePolicy(p.status)) generateInstallments(s, p);
      pushActivity('policy', `Policy updated: ${p.policyNumber}`, p.ownerId);
      return { id };
    }, 350),

  changeStatus: (id, input) =>
    simulate(() => {
      const s = getState();
      const p = find(id);
      if (!canTransition(p.status, input.status)) {
        throw new ApiError({ status: 409, code: 'rule_violation', rule: 'BR-POL-03', message: `A policy cannot move from ${POLICY_STATUS_LABEL[p.status]} to ${POLICY_STATUS_LABEL[input.status]}.` });
      }
      const reason = input.reason?.trim() ?? '';
      if (REASON_REQUIRED.includes(input.status) && reason.length < 5) throw invalid({ reason: ['Give a reason (at least 5 characters).'] });
      if (input.status === 'lapsed' && !input.confirmed) {
        throw new ApiError({ status: 409, code: 'rule_violation', rule: 'BR-SAFE-01', message: 'Only you can mark a policy as lapsed, and it must be confirmed.' });
      }
      const from = p.status;
      p.status = input.status;
      p.history.unshift(history('status', `Status changed from ${POLICY_STATUS_LABEL[from]} to ${POLICY_STATUS_LABEL[input.status]}`, reason || undefined));
      if (isActivePolicy(p.status)) {
        generateInstallments(s, p);
        ensureDelivery(p);
      }
      pushActivity('policy', `${p.policyNumber} is now ${POLICY_STATUS_LABEL[p.status]}`, p.ownerId);
      return { status: p.status };
    }, 350),

  addDocument: (id, input) =>
    simulate(() => {
      const p = find(id);
      const check = validateUpload({ name: input.name, size: input.sizeBytes, type: input.mimeType });
      if (!check.ok) throw invalid({ file: [check.error!] });
      const doc = { id: uid('pdoc'), ...input, uploadedAt: new Date().toISOString() };
      p.documents.unshift(doc);
      p.history.unshift(history('document', `Document added: ${doc.name}`));
      return doc;
    }, 350),

  removeDocument: (id, documentId) =>
    simulate(() => {
      const p = find(id);
      const doc = p.documents.find((d) => d.id === documentId);
      p.documents = p.documents.filter((d) => d.id !== documentId);
      if (doc) p.history.unshift(history('document', `Document removed: ${doc.name}`));
    }, 200),

  importReport: (input) =>
    simulate(() => {
      const s = getState();
      // Client: the chosen one, or a new one from the report (no birth date / contact on the report → tagged).
      let owner: Client | undefined;
      let clientCreated = false;
      if (input.clientId) {
        owner = s.clients.find((c) => c.id === input.clientId);
        if (!owner) throw notFound();
        if (owner.status === 'prospect') owner.status = 'active';
      } else {
        const c = input.client;
        if (!c?.firstName?.trim() || !c.lastName?.trim()) throw invalid({ 'client.firstName': ['Enter the first and last name.'] });
        owner = {
          id: uid('c'), firstName: c.firstName.trim(), middleName: c.middleName?.trim() || undefined, lastName: c.lastName.trim(), email: c.email?.trim().toLowerCase() ?? '', phone: c.phone ?? '',
          birthDate: c.birthDate ?? '', address: c.address ? { line1: c.address } : undefined, mailingAddress: c.mailingAddress && c.mailingAddress !== c.address ? { line1: c.mailingAddress } : undefined,
          status: 'active', source: 'Policy report import', tags: ['Imported', ...(c.birthDate ? [] : ['Needs birth date'])], clientSince: todayManila(), dependents: [], documents: [], notes: [],
        };
        s.clients.unshift(owner);
        clientCreated = true;
      }
      const policyInput = { ...input.policy, ownerId: owner.id } as unknown as PolicyInput;
      const existing = s.policies.find((p) => p.policyNumber.toUpperCase() === normalizePolicyNumber(input.policy.policyNumber));
      if (existing && existing.ownerId !== owner.id) throw invalid({ policyNumber: ['This policy number is already registered for another client.'] });
      const errors = validate(s, policyInput, existing?.id);
      if (Object.keys(errors).length) {
        if (clientCreated) s.clients = s.clients.filter((c) => c.id !== owner!.id);
        throw invalid(errors);
      }
      const policy = existing ?? ({ id: uid('p'), documents: [], history: [] } as unknown as Policy);
      apply(policy, policyInput);
      policy.status = input.policy.status;
      policy.history.unshift(history(existing ? 'edited' : 'created', existing ? 'Updated from the Policy Information Report' : 'Imported from the Policy Information Report'));
      if (!existing) s.policies.unshift(policy);
      if (policy.issueDate < owner.clientSince) owner.clientSince = policy.issueDate;
      if (isActivePolicy(policy.status)) {
        generateInstallments(s, policy);
        ensureDelivery(policy);
        if (input.delivery === 'delivered') markDeliveredOnImport(policy);
      }
      pushActivity('policy', `Policy imported from report: ${policy.policyNumber} — ${fullName(owner)}`, owner.id);
      return { policyId: policy.id, clientId: owner.id, policyCreated: !existing, clientCreated };
    }, 500),

  owners: () =>
    simulate(
      () =>
        getState()
          .clients.filter((c) => !c.archivedAt && c.status !== 'prospect')
          .map((c) => ({ id: c.id, name: fullName(c), status: c.status }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      120,
    ),
};
