// Mock Clients API. Enforces the same business rules the Laravel services will (BR-CLI-*, BR-POL-05), so the UI
// is built against real behaviour: duplicate detection, archive protection, conversion rules, upload limits.
import type { ClientsApi } from '@/services/contracts';
import { ApiError } from '@/services/http/errors';
import type { ClientDetail, ClientInput, ClientListParams, ClientRow, ClientSortKey } from '@/types/clients';
import type { Client } from '@/types/domain';
import { ageOn, daysFromToday, isValidISODate, nextOccurrence, todayManila } from '@/lib/manila';
import { annualPremiumCents, balanceCents, isOverdue } from '@/lib/premiums';
import { isPhMobile, normalizePhone } from '@/lib/phone';
import { validateUpload } from '@/lib/files';
import { firstIssueYear } from '@/lib/clientSince';
import { uid } from '@/lib/utils';
import { simulate } from './db';
import { fullName } from './selectors';
import { getState, pushActivity, type MockState } from './store';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const activePolicy = (s: string) => s === 'in_force' || s === 'reinstated';

const invalid = (errors: Record<string, string[]>) => new ApiError({ status: 422, code: 'validation_failed', message: 'The given data was invalid.', errors });
const notFound = () => new ApiError({ status: 404, code: 'not_found', message: 'Client was not found.' });

function find(id: string): Client {
  const c = getState().clients.find((x) => x.id === id);
  if (!c) throw notFound();
  return c;
}

function toRow(s: MockState, c: Client): ClientRow {
  const policies = s.policies.filter((p) => p.ownerId === c.id);
  const active = policies.filter((p) => activePolicy(p.status));
  const occ = c.birthDate ? nextOccurrence(c.birthDate) : null;
  return {
    id: c.id,
    fullName: fullName(c),
    status: c.status,
    phone: c.phone,
    email: c.email,
    occupation: c.occupation,
    tags: c.tags,
    policyCount: policies.length,
    activePolicyCount: active.length,
    annualPremiumCents: active.reduce((sum, p) => sum + annualPremiumCents(p.premiumCents, p.mode), 0),
    nextBirthday: occ?.date ?? '',
    turningAge: occ?.count ?? 0,
    lastContactedAt: c.lastContactedAt,
    clientSince: c.clientSince,
    archived: !!c.archivedAt,
  };
}

const SORTERS: Record<ClientSortKey, (a: ClientRow, b: ClientRow) => number> = {
  name: (a, b) => a.fullName.localeCompare(b.fullName),
  status: (a, b) => a.status.localeCompare(b.status) || a.fullName.localeCompare(b.fullName),
  policies: (a, b) => a.activePolicyCount - b.activePolicyCount,
  premium: (a, b) => a.annualPremiumCents - b.annualPremiumCents,
  birthday: (a, b) => (a.nextBirthday || '9999').localeCompare(b.nextBirthday || '9999'),
  since: (a, b) => a.clientSince.localeCompare(b.clientSince),
  contacted: (a, b) => (a.lastContactedAt ?? '').localeCompare(b.lastContactedAt ?? ''),
};

function filtered(s: MockState, p: ClientListParams): ClientRow[] {
  const q = p.q?.trim().toLowerCase();
  const qDigits = q ? normalizePhone(q) : '';
  const policyNumbers = new Map<string, string>();
  if (q) s.policies.forEach((pol) => policyNumbers.set(pol.ownerId, `${policyNumbers.get(pol.ownerId) ?? ''} ${pol.policyNumber.toLowerCase()}`));

  const rows = s.clients
    .filter((c) => (p.showArchived ? !!c.archivedAt : !c.archivedAt))
    .filter((c) => !p.status || p.status === 'all' || c.status === p.status)
    .filter((c) => !p.tag || c.tags.includes(p.tag))
    .filter((c) => !p.birthMonth || (c.birthDate && Number(c.birthDate.slice(5, 7)) === p.birthMonth))
    // Issue year = year of the client's first policy (stored as clientSince).
    .filter((c) => !p.sinceYear || (c.status !== 'prospect' && Number(c.clientSince.slice(0, 4)) === p.sinceYear))
    .filter((c) => {
      if (!q) return true;
      const hay = `${fullName(c)} ${c.firstName} ${c.lastName} ${c.email} ${c.phone}${policyNumbers.get(c.id) ?? ''}`.toLowerCase();
      return hay.includes(q) || (qDigits.length >= 4 && normalizePhone(c.phone).includes(qDigits));
    })
    .map((c) => toRow(s, c))
    .filter((r) => !p.hasPolicy || p.hasPolicy === 'all' || (p.hasPolicy === 'yes' ? r.activePolicyCount > 0 : r.activePolicyCount === 0));

  const cmp = SORTERS[p.sort ?? 'name'];
  const dir = p.dir === 'desc' ? -1 : 1;
  return rows.sort((a, b) => cmp(a, b) * dir || a.fullName.localeCompare(b.fullName));
}

/** Server-side re-validation (never trust the form). Returns field → messages keyed like the form fields. */
function validate(input: ClientInput, existing?: Client): Record<string, string[]> {
  const e: Record<string, string[]> = {};
  const add = (k: string, m: string) => (e[k] = [...(e[k] ?? []), m]);
  if (!['prospect', 'active', 'orphaned', 'inactive'].includes(input.status)) add('status', 'Choose a status.');
  if (!input.firstName.trim()) add('firstName', 'First name is required.');
  if (!input.lastName.trim()) add('lastName', 'Last name is required.');
  if (!input.phone.trim() && !input.email.trim()) add('phone', 'Provide a mobile number or an email.');
  if (input.phone.trim() && !isPhMobile(input.phone)) add('phone', 'Use a PH mobile number, e.g. 0917 123 4567.');
  if (input.email.trim() && !EMAIL_RE.test(input.email.trim())) add('email', 'Enter a valid email address.');
  if (input.birthDate) {
    if (!isValidISODate(input.birthDate) || daysFromToday(input.birthDate) >= 0) add('birthDate', 'Birth date must be a valid date in the past.');
    else if (ageOn(input.birthDate) > 110) add('birthDate', 'Birth date looks wrong (over 110 years).');
  } else if (input.status !== 'prospect') add('birthDate', 'Birth date is required for clients.');
  if (input.address?.zip && !/^\d{4}$/.test(input.address.zip)) add('address.zip', 'ZIP code must be 4 digits.');
  if (input.mailingAddress?.zip && !/^\d{4}$/.test(input.mailingAddress.zip)) add('mailingAddress.zip', 'ZIP code must be 4 digits.');
  if (input.status !== 'prospect' && input.clientSince) {
    if (!isValidISODate(input.clientSince) || daysFromToday(input.clientSince) > 0) add('clientSince', 'The issue year can’t be in the future.');
    else {
      // Same rule as the form: 2015 on (orphaned clients: 1980 on); a year already saved for this client always counts.
      const first = firstIssueYear(input.status, existing && existing.status !== 'prospect' ? existing.clientSince : undefined);
      if (input.clientSince < `${first}-01-01`) add('clientSince', `The issue year can go back to ${first} at the earliest.`);
    }
  }
  return e;
}

function duplicates(s: MockState, input: Pick<ClientInput, 'phone' | 'email' | 'firstName' | 'lastName' | 'birthDate'>, excludeId?: string): ClientRow[] {
  const phone = normalizePhone(input.phone);
  const email = input.email.trim().toLowerCase();
  const first = input.firstName.trim().toLowerCase();
  const last = input.lastName.trim().toLowerCase();
  return s.clients
    .filter((c) => c.id !== excludeId && !c.archivedAt)
    .filter(
      (c) =>
        (phone && normalizePhone(c.phone) === phone) ||
        (email && c.email.toLowerCase() === email) ||
        (!!input.birthDate && c.birthDate === input.birthDate && c.firstName.toLowerCase() === first && c.lastName.toLowerCase() === last),
    )
    .map((c) => toRow(s, c));
}

function apply(c: Client, input: ClientInput) {
  c.firstName = input.firstName.trim();
  c.middleName = input.middleName?.trim() || undefined;
  c.lastName = input.lastName.trim();
  c.suffix = input.suffix?.trim() || undefined;
  c.sex = input.sex;
  c.civilStatus = input.civilStatus;
  c.birthDate = input.birthDate;
  c.phone = normalizePhone(input.phone);
  c.email = input.email.trim().toLowerCase();
  c.address = input.address;
  c.mailingAddress = input.mailingAddress;
  c.occupation = input.occupation?.trim() || undefined;
  c.employer = input.employer?.trim() || undefined;
  c.incomeBand = input.incomeBand;
  c.status = input.status;
  c.source = input.source?.trim() || undefined;
  c.tags = [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))].slice(0, 20);
}

export const mockClients: ClientsApi = {
  list: (params = {}) =>
    simulate(() => {
      const rows = filtered(getState(), params);
      const perPage = Math.min(100, Math.max(1, params.perPage ?? 25));
      const lastPage = Math.max(1, Math.ceil(rows.length / perPage));
      const page = Math.min(Math.max(1, params.page ?? 1), lastPage);
      return { data: rows.slice((page - 1) * perPage, page * perPage), meta: { page, perPage, total: rows.length, lastPage } };
    }, 300),

  listAll: (params = {}) => simulate(() => filtered(getState(), params), 300),

  get: (id) =>
    simulate(() => {
      const s = getState();
      const c = find(id);
      const row = toRow(s, c);
      const policies = s.policies.filter((p) => p.ownerId === id);
      const installments = s.installments.filter((i) => i.ownerId === id && isOverdue(i) && activePolicy(s.policies.find((p) => p.id === i.policyId)?.status ?? ''));
      const detail: ClientDetail = {
        ...c,
        fullName: row.fullName,
        archived: !!c.archivedAt,
        age: c.birthDate ? ageOn(c.birthDate) : 0,
        nextBirthday: row.nextBirthday,
        turningAge: row.turningAge,
        annualPremiumCents: row.annualPremiumCents,
        overdueCents: installments.reduce((sum, i) => sum + balanceCents(i), 0),
        policies: policies.map((p) => {
          const occ = activePolicy(p.status) ? nextOccurrence(p.issueDate) : null;
          return {
            id: p.id,
            policyNumber: p.policyNumber,
            productName: p.productName,
            productType: p.productType,
            status: p.status,
            mode: p.mode,
            premiumCents: p.premiumCents,
            issueDate: p.issueDate,
            nextAnniversary: occ && occ.count >= 1 ? occ.date : undefined,
            overdueCount: s.installments.filter((i) => i.policyId === p.id && isOverdue(i)).length,
          };
        }),
        tasks: s.tasks.filter((t) => t.clientId === id || t.clientName === row.fullName).sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
        timeline: s.activities.filter((a) => a.clientId === id).sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
      };
      return detail;
    }, 300),

  create: (input, opts) =>
    simulate(() => {
      const s = getState();
      const errors = validate(input);
      if (Object.keys(errors).length) throw invalid(errors);
      const dupes = duplicates(s, input);
      if (dupes.length && !opts?.allowDuplicate) {
        throw new ApiError({ status: 409, code: 'duplicate', message: `This looks like an existing client: ${dupes.map((d) => d.fullName).join(', ')}.`, data: dupes });
      }
      const client = { id: uid('c'), clientSince: todayManila(), dependents: [], documents: [], notes: [] } as unknown as Client;
      apply(client, input);
      client.clientSince = client.status !== 'prospect' && input.clientSince ? input.clientSince : todayManila();
      s.clients.unshift(client);
      pushActivity('client', `New ${client.status === 'prospect' ? 'prospect' : 'client'} added: ${fullName(client)}`, client.id);
      return { id: client.id };
    }, 400),

  quickCreate: (input) =>
    simulate(() => {
      const s = getState();
      const parts = input.fullName.trim().split(/\s+/);
      const lastName = parts.length > 1 ? parts.pop()! : parts[0];
      const firstName = parts.length ? parts.join(' ') : lastName;
      const dupes = duplicates(s, { phone: input.phone, email: input.email, firstName, lastName, birthDate: input.birthDate });
      if (dupes.length) {
        throw new ApiError({ status: 409, code: 'duplicate', message: `A client with the same email, mobile number or name and birth date already exists: ${dupes[0].fullName}.`, data: dupes });
      }
      const client: Client = {
        id: uid('c'),
        firstName,
        lastName,
        email: input.email.trim().toLowerCase(),
        phone: normalizePhone(input.phone),
        birthDate: input.birthDate,
        status: input.status,
        clientSince: todayManila(),
        tags: [],
        dependents: [],
        documents: [],
        notes: [],
      };
      s.clients.unshift(client);
      pushActivity('client', `New ${client.status === 'prospect' ? 'prospect' : 'client'} added: ${fullName(client)}`, client.id);
      return { id: client.id };
    }, 400),

  update: (id, input) =>
    simulate(() => {
      const s = getState();
      const c = find(id);
      const errors = validate(input, c);
      if (Object.keys(errors).length) throw invalid(errors);
      const clash = duplicates(s, input, id).find((d) => normalizePhone(d.phone) === normalizePhone(input.phone) && !!input.phone);
      if (clash) throw invalid({ phone: [`This mobile number already belongs to ${clash.fullName}.`] });
      const wasProspect = c.status === 'prospect';
      apply(c, input);
      if (c.status !== 'prospect' && input.clientSince) c.clientSince = input.clientSince;
      else if (wasProspect && c.status !== 'prospect') c.clientSince = todayManila();
      pushActivity('client', `Profile updated: ${fullName(c)}`, id);
      return { id };
    }, 350),

  archive: (id, opts) =>
    simulate(() => {
      const s = getState();
      const c = find(id);
      const active = s.policies.filter((p) => p.ownerId === id && activePolicy(p.status)).length;
      if (active > 0 && !opts?.force) {
        throw new ApiError({ status: 409, code: 'rule_violation', rule: 'BR-POL-05', message: `${fullName(c)} has ${active} active ${active === 1 ? 'policy' : 'policies'}. Archiving hides the client, but their policies stay in force.`, data: { activePolicies: active } });
      }
      c.archivedAt = new Date().toISOString();
      pushActivity('client', `Client archived: ${fullName(c)}`, id);
    }, 300),

  restore: (id) =>
    simulate(() => {
      const c = find(id);
      c.archivedAt = undefined;
      pushActivity('client', `Client restored: ${fullName(c)}`, id);
    }, 250),

  remove: (id) =>
    simulate(() => {
      const s = getState();
      const c = find(id);
      if (!c.archivedAt) throw new ApiError({ status: 409, code: 'rule_violation', rule: 'BR-CLI-05', message: 'Archive the client first; only archived clients can be deleted permanently.' });
      const policies = s.policies.filter((p) => p.ownerId === id).length;
      const cases = s.newBusiness.filter((n) => n.clientId === id).length;
      if (policies > 0 || cases > 0) {
        const what = policies > 0 ? `${policies} ${policies === 1 ? 'policy' : 'policies'}` : `${cases} New Business ${cases === 1 ? 'case' : 'cases'}`;
        throw new ApiError({ status: 409, code: 'rule_violation', rule: 'BR-CLI-05', message: `${fullName(c)} has ${what} on record, so the client can’t be deleted. Keep them archived instead.`, data: { policies, newBusinessCases: cases } });
      }
      s.clients.splice(s.clients.indexOf(c), 1);
      pushActivity('client', `Client deleted: ${fullName(c)}`);
    }, 300),

  convert: (id) =>
    simulate(() => {
      const c = find(id);
      if (c.status !== 'prospect') throw new ApiError({ status: 409, code: 'rule_violation', rule: 'BR-CLI-02', message: 'Only prospects can be converted to clients.' });
      if (!c.birthDate) throw invalid({ birthDate: ['Add the birth date before converting to a client.'] });
      c.status = 'active';
      c.clientSince = todayManila();
      pushActivity('client', `${fullName(c)} became a client`, id);
    }, 300),

  addNote: (id, body) =>
    simulate(() => {
      const c = find(id);
      const text = body.trim();
      if (!text) throw invalid({ body: ['Write something before saving.'] });
      if (text.length > 2000) throw invalid({ body: ['Notes are limited to 2,000 characters.'] });
      const note = { id: uid('note'), body: text, createdAt: new Date().toISOString() };
      c.notes.unshift(note);
      pushActivity('client', `Note added for ${fullName(c)}`, id);
      return note;
    }, 250),

  removeNote: (id, noteId) =>
    simulate(() => {
      const c = find(id);
      c.notes = c.notes.filter((n) => n.id !== noteId);
    }, 200),

  addDependent: (id, input) =>
    simulate(() => {
      const c = find(id);
      const errors: Record<string, string[]> = {};
      if (input.name.trim().length < 2) errors.name = ['Enter the full name.'];
      if (input.percent < 0 || input.percent > 100 || !Number.isFinite(input.percent)) errors.percent = ['Share must be between 0 and 100%.'];
      if (input.isBeneficiary && input.percent <= 0) errors.percent = ['A beneficiary needs a share above 0%.'];
      if (input.birthDate && (!isValidISODate(input.birthDate) || daysFromToday(input.birthDate) >= 0)) errors.birthDate = ['Birth date must be a valid date in the past.'];
      const current = c.dependents.filter((d) => d.isBeneficiary).reduce((sum, d) => sum + d.percent, 0);
      if (input.isBeneficiary && current + input.percent > 100) errors.percent = [`Beneficiary shares would total ${current + input.percent}%. Only ${100 - current}% is left.`];
      if (Object.keys(errors).length) throw invalid(errors);
      const dep = { id: uid('dep'), ...input, name: input.name.trim(), percent: input.isBeneficiary ? input.percent : 0 };
      c.dependents.push(dep);
      pushActivity('client', `${input.isBeneficiary ? 'Beneficiary' : 'Dependent'} added for ${fullName(c)}: ${dep.name}`, id);
      return dep;
    }, 250),

  removeDependent: (id, dependentId) =>
    simulate(() => {
      const c = find(id);
      c.dependents = c.dependents.filter((d) => d.id !== dependentId);
    }, 200),

  addDocument: (id, input) =>
    simulate(() => {
      const c = find(id);
      const check = validateUpload({ name: input.name, size: input.sizeBytes, type: input.mimeType });
      if (!check.ok) throw invalid({ file: [check.error!] });
      const doc = { id: uid('doc'), ...input, uploadedAt: new Date().toISOString() };
      c.documents.unshift(doc);
      pushActivity('client', `Document added for ${fullName(c)}: ${doc.name}`, id);
      return doc;
    }, 350),

  removeDocument: (id, documentId) =>
    simulate(() => {
      const c = find(id);
      c.documents = c.documents.filter((d) => d.id !== documentId);
    }, 200),

  bulkAddTag: (ids, tag) =>
    simulate(() => {
      const t = tag.trim();
      if (!t || t.length > 30) throw invalid({ tag: ['Enter a tag of 1–30 characters.'] });
      let updated = 0;
      getState().clients.filter((c) => ids.includes(c.id)).forEach((c) => {
        if (!c.tags.includes(t) && c.tags.length < 20) {
          c.tags.push(t);
          updated += 1;
        }
      });
      return { updated };
    }, 250),

  tags: () => simulate(() => [...new Set(getState().clients.flatMap((c) => c.tags))].sort(), 100),
};
