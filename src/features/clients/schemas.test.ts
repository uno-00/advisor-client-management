import { describe, expect, it } from 'vitest';
import { dayOffset } from '@/lib/manila';
import { clientFormSchema, dependentSchema, emptyClientForm, noteSchema, splitTags, toClientInput } from './schemas';

const valid = { ...emptyClientForm, firstName: 'Maria', lastName: 'Santos', phone: '0917 123 4567', birthDate: '1988-03-14', status: 'active' as const };
const issue = (v: object, field: string) => {
  const r = clientFormSchema.safeParse(v);
  return r.success ? undefined : r.error.issues.find((i) => i.path[0] === field)?.message;
};

describe('clientFormSchema', () => {
  it('accepts a minimal valid client', () => expect(clientFormSchema.safeParse(valid).success).toBe(true));

  it('requires first and last name, allowing accents, hyphens and apostrophes', () => {
    expect(issue({ ...valid, firstName: '' }, 'firstName')).toMatch(/required/);
    expect(issue({ ...valid, lastName: '' }, 'lastName')).toMatch(/required/);
    expect(clientFormSchema.safeParse({ ...valid, firstName: "Ma. Lourdes", lastName: "De la Peña-O'Brien" }).success).toBe(true);
    expect(issue({ ...valid, firstName: 'R2D2' }, 'firstName')).toMatch(/letters/);
  });

  it('needs at least a mobile number or an email', () => {
    expect(issue({ ...valid, phone: '', email: '' }, 'phone')).toMatch(/mobile number or an email/);
    expect(clientFormSchema.safeParse({ ...valid, phone: '', email: 'maria@example.test' }).success).toBe(true);
  });

  it('validates the formats that are provided', () => {
    expect(issue({ ...valid, phone: '12345' }, 'phone')).toMatch(/PH mobile/);
    expect(issue({ ...valid, email: 'not-an-email' }, 'email')).toMatch(/valid email/);
    expect(issue({ ...valid, zip: '12' }, 'zip')).toMatch(/4 digits/);
  });

  it('requires a birth date for clients but not prospects (BR-CLI)', () => {
    expect(issue({ ...valid, birthDate: '' }, 'birthDate')).toMatch(/required for clients/);
    expect(clientFormSchema.safeParse({ ...valid, birthDate: '', status: 'prospect' }).success).toBe(true);
  });

  it('rejects future, impossible and implausible birth dates', () => {
    expect(issue({ ...valid, birthDate: dayOffset(1) }, 'birthDate')).toMatch(/past/);
    expect(issue({ ...valid, birthDate: '2026-02-30' }, 'birthDate')).toMatch(/valid date/);
    expect(issue({ ...valid, birthDate: '1900-01-01' }, 'birthDate')).toMatch(/110/);
  });

  it('issue year: 2015 on; orphaned clients 1980 on; a year already saved for the client is always accepted', () => {
    expect(issue({ ...valid, clientSinceYear: '2010' }, 'clientSinceYear')).toBe('Choose a year from 2015 to 2026');
    expect(issue({ ...valid, clientSinceYear: '2010', savedSince: '2010-04-01' }, 'clientSinceYear')).toBeUndefined();
    expect(issue({ ...valid, status: 'orphaned', clientSinceYear: '1990' }, 'clientSinceYear')).toBeUndefined();
    expect(issue({ ...valid, status: 'orphaned', clientSinceYear: '1975' }, 'clientSinceYear')).toBe('Choose a year from 1980 to 2026');
  });

  it('limits tags', () => {
    expect(issue({ ...valid, tags: 'a'.repeat(31) }, 'tags')).toMatch(/30 characters/);
    expect(issue({ ...valid, tags: Array.from({ length: 21 }, (_, i) => `t${i}`).join(',') }, 'tags')).toMatch(/at most 20/);
  });
});

describe('form ↔ API mapping', () => {
  it('splits and de-duplicates tags', () => {
    expect(splitTags(' VIP, Referral ,VIP,, ')).toEqual(['VIP', 'Referral']);
  });

  it('omits empty optional fields', () => {
    const input = toClientInput({ ...valid, tags: 'VIP' });
    expect(input.middleName).toBeUndefined();
    expect(input.address).toBeUndefined();
    expect(input.sex).toBeUndefined();
    expect(input.tags).toEqual(['VIP']);
  });

  it('keeps the address when any part is given', () => {
    expect(toClientInput({ ...valid, city: 'Makati' }).address).toEqual({ line1: undefined, city: 'Makati', province: undefined, zip: undefined });
  });
});

describe('dependentSchema', () => {
  const dep = { name: 'Jose Santos', relationship: 'spouse', birthDate: '', isBeneficiary: true, percent: 50 };
  it('accepts a valid beneficiary', () => expect(dependentSchema.safeParse(dep).success).toBe(true));
  it('needs a share above 0% for beneficiaries, but not for plain dependents', () => {
    expect(dependentSchema.safeParse({ ...dep, percent: 0 }).success).toBe(false);
    expect(dependentSchema.safeParse({ ...dep, isBeneficiary: false, percent: 0 }).success).toBe(true);
  });
  it('bounds the share to 0–100 and the birth date to the past', () => {
    expect(dependentSchema.safeParse({ ...dep, percent: 101 }).success).toBe(false);
    expect(dependentSchema.safeParse({ ...dep, percent: -5 }).success).toBe(false);
    expect(dependentSchema.safeParse({ ...dep, birthDate: dayOffset(3) }).success).toBe(false);
  });
});

describe('noteSchema', () => {
  it('requires text and caps length at 2,000', () => {
    expect(noteSchema.safeParse({ body: '   ' }).success).toBe(false);
    expect(noteSchema.safeParse({ body: 'x'.repeat(2000) }).success).toBe(true);
    expect(noteSchema.safeParse({ body: 'x'.repeat(2001) }).success).toBe(false);
  });
});
