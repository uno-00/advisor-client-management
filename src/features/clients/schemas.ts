// Client form validation (mirrors the server rules in the SRS: FR-CLI input table, BR-CLI-03).
import { z } from 'zod';
import type { ClientDetail, ClientInput, DependentInput } from '@/types/clients';
import { ageOn, daysFromToday, isValidISODate, todayManila } from '@/lib/manila';
import { clientSinceFromYear, firstIssueYear } from '@/lib/clientSince';

const currentYear = () => Number(todayManila().slice(0, 4));
import { isPhMobile } from '@/lib/phone';

const name = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .max(60, 'Keep it under 60 characters')
    .regex(/^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u, 'Use letters, spaces, hyphens and apostrophes only');

const optionalText = (max: number) => z.string().trim().max(max, `Keep it under ${max} characters`);

export const clientFormSchema = z
  .object({
    firstName: name('First name'),
    middleName: optionalText(40),
    lastName: name('Last name'),
    suffix: optionalText(10),
    sex: z.enum(['', 'male', 'female', 'other']),
    civilStatus: z.enum(['', 'single', 'married', 'widowed', 'separated', 'other']),
    birthDate: z.string(),
    phone: z.string().trim(),
    email: z.string().trim(),
    line1: optionalText(120),
    city: optionalText(60),
    province: optionalText(60),
    zip: z.string().trim(),
    /** Mailing address is the same as the residence address (the usual case). */
    mailingSame: z.boolean(),
    mLine1: optionalText(120),
    mCity: optionalText(60),
    mProvince: optionalText(60),
    mZip: z.string().trim(),
    occupation: optionalText(80),
    employer: optionalText(80),
    incomeBand: z.enum(['', 'below_20k', '20k_50k', '50k_100k', '100k_250k', 'above_250k']),
    status: z.enum(['prospect', 'active', 'orphaned', 'inactive']),
    source: optionalText(60),
    /** Comma-separated in the form; split into an array on submit. */
    tags: z.string().trim().max(300, 'Too many tags'),
    /** Issue year: year their first policy was issued (2015 → this year). Not used for prospects. */
    clientSinceYear: z.string(),
    /** The issue date already saved for this client (editing): that year is always accepted. Not a field. */
    savedSince: z.string(),
  })
  .superRefine((v, ctx) => {
    const add = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (!v.phone && !v.email) add('phone', 'Provide a mobile number or an email');
    if (v.phone && !isPhMobile(v.phone)) add('phone', 'Use a PH mobile number, e.g. 0917 123 4567');
    if (v.email && !z.string().email().safeParse(v.email).success) add('email', 'Enter a valid email address');
    if (!v.birthDate) {
      if (v.status !== 'prospect') add('birthDate', 'Birth date is required for clients');
    } else if (!isValidISODate(v.birthDate) || daysFromToday(v.birthDate) >= 0) add('birthDate', 'Birth date must be a valid date in the past');
    else if (ageOn(v.birthDate) > 110) add('birthDate', 'Birth date looks wrong (over 110 years)');
    if (v.zip && !/^\d{4}$/.test(v.zip)) add('zip', 'ZIP code must be 4 digits');
    if (!v.mailingSame) {
      if (!v.mLine1 && !v.mCity) add('mLine1', 'Enter the mailing address, or tick “Same as residence address”');
      if (v.mZip && !/^\d{4}$/.test(v.mZip)) add('mZip', 'ZIP code must be 4 digits');
    }
    if (v.status !== 'prospect') {
      const y = Number(v.clientSinceYear);
      const first = firstIssueYear(v.status, v.savedSince);
      if (!Number.isInteger(y) || y < first || y > currentYear()) add('clientSinceYear', `Choose a year from ${first} to ${currentYear()}`);
    }
    const tags = splitTags(v.tags);
    if (tags.length > 20) add('tags', 'Use at most 20 tags');
    if (tags.some((t) => t.length > 30)) add('tags', 'Each tag must be 30 characters or fewer');
  });

export type ClientFormValues = z.infer<typeof clientFormSchema>;

export const splitTags = (s: string) => [...new Set(s.split(',').map((t) => t.trim()).filter(Boolean))];

export const emptyClientForm: ClientFormValues = {
  firstName: '', middleName: '', lastName: '', suffix: '', sex: '', civilStatus: '', birthDate: '', phone: '', email: '',
  line1: '', city: '', province: '', zip: '', mailingSame: true, mLine1: '', mCity: '', mProvince: '', mZip: '', occupation: '', employer: '', incomeBand: '', status: 'prospect', source: '', tags: '', clientSinceYear: String(currentYear()), savedSince: '',
};

/** `existingSince` keeps the exact date when editing and the year was not changed. */
export function toClientInput(v: ClientFormValues, existingSince?: string): ClientInput {
  const address = { line1: v.line1 || undefined, city: v.city || undefined, province: v.province || undefined, zip: v.zip || undefined };
  const mailing = { line1: v.mLine1 || undefined, city: v.mCity || undefined, province: v.mProvince || undefined, zip: v.mZip || undefined };
  return {
    firstName: v.firstName,
    middleName: v.middleName || undefined,
    lastName: v.lastName,
    suffix: v.suffix || undefined,
    sex: v.sex || undefined,
    civilStatus: v.civilStatus || undefined,
    birthDate: v.birthDate,
    phone: v.phone,
    email: v.email,
    address: Object.values(address).some(Boolean) ? address : undefined,
    mailingAddress: !v.mailingSame && Object.values(mailing).some(Boolean) ? mailing : undefined,
    occupation: v.occupation || undefined,
    employer: v.employer || undefined,
    // Monthly income is no longer asked (only occupation and employer); saving clears an old value.
    incomeBand: undefined,
    status: v.status,
    source: v.source || undefined,
    tags: splitTags(v.tags),
    clientSince: v.status === 'prospect' ? undefined : clientSinceFromYear(Number(v.clientSinceYear), existingSince),
  };
}

export function fromClientDetail(c: ClientDetail): ClientFormValues {
  return {
    firstName: c.firstName, middleName: c.middleName ?? '', lastName: c.lastName, suffix: c.suffix ?? '', sex: c.sex ?? '', civilStatus: c.civilStatus ?? '',
    birthDate: c.birthDate, phone: c.phone, email: c.email, line1: c.address?.line1 ?? '', city: c.address?.city ?? '', province: c.address?.province ?? '', zip: c.address?.zip ?? '',
    mailingSame: !c.mailingAddress, mLine1: c.mailingAddress?.line1 ?? '', mCity: c.mailingAddress?.city ?? '', mProvince: c.mailingAddress?.province ?? '', mZip: c.mailingAddress?.zip ?? '',
    occupation: c.occupation ?? '', employer: c.employer ?? '', incomeBand: c.incomeBand ?? '', status: c.status, source: c.source ?? '', tags: c.tags.join(', '),
    clientSinceYear: c.status === 'prospect' || !c.clientSince ? String(currentYear()) : c.clientSince.slice(0, 4),
    savedSince: c.status === 'prospect' ? '' : (c.clientSince ?? ''),
  };
}

export const noteSchema = z.object({ body: z.string().trim().min(1, 'Write something before saving').max(2000, 'Notes are limited to 2,000 characters') });
export type NoteValues = z.infer<typeof noteSchema>;

export const dependentSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter the full name').max(80, 'Keep it under 80 characters'),
    relationship: z.enum(['spouse', 'child', 'parent', 'sibling', 'other']),
    birthDate: z.string(),
    isBeneficiary: z.boolean(),
    percent: z.coerce.number({ invalid_type_error: 'Enter a number' }).min(0, 'Cannot be negative').max(100, 'Cannot exceed 100%'),
  })
  .superRefine((v, ctx) => {
    if (v.birthDate && (!isValidISODate(v.birthDate) || daysFromToday(v.birthDate) >= 0)) ctx.addIssue({ code: 'custom', path: ['birthDate'], message: 'Birth date must be in the past' });
    if (v.isBeneficiary && v.percent <= 0) ctx.addIssue({ code: 'custom', path: ['percent'], message: 'A beneficiary needs a share above 0%' });
  });
export type DependentFormValues = z.input<typeof dependentSchema>;

export const toDependentInput = (v: z.output<typeof dependentSchema>): DependentInput => ({
  name: v.name,
  relationship: v.relationship,
  birthDate: v.birthDate || undefined,
  isBeneficiary: v.isBeneficiary,
  percent: v.isBeneficiary ? v.percent : 0,
});
