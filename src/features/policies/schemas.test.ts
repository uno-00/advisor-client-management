import { describe, expect, it } from 'vitest';
import { dayOffset } from '@/lib/manila';
import { ALLOWED_TRANSITIONS, canTransition, isActivePolicy, isTerminalPolicy, normalizePolicyNumber } from '@/lib/policyRules';
import { emptyBeneficiary, emptyFund, emptyPolicyForm, emptyRider, policyFormSchema, toPolicyInput } from './schemas';

const valid = { ...emptyPolicyForm('c_001'), policyNumber: 'pl-12345', productName: 'Whole Life Protect', issueDate: dayOffset(-30), premium: '2,500.00' };
const issue = (v: object, path: string) => {
  const r = policyFormSchema.safeParse(v);
  return r.success ? undefined : r.error.issues.find((i) => i.path.join('.') === path)?.message;
};

describe('policyFormSchema', () => {
  it('accepts a minimal valid policy', () => expect(policyFormSchema.safeParse(valid).success).toBe(true));

  it('requires an owner and a well-formed policy number', () => {
    expect(issue({ ...valid, ownerId: '' }, 'ownerId')).toMatch(/owner/);
    expect(issue({ ...valid, policyNumber: 'ab' }, 'policyNumber')).toMatch(/4–20/);
    expect(issue({ ...valid, policyNumber: 'bad number!' }, 'policyNumber')).toMatch(/4–20/);
  });

  it('validates the premium as a peso amount', () => {
    expect(issue({ ...valid, premium: '' }, 'premium')).toMatch(/amount/);
    expect(issue({ ...valid, premium: 'abc' }, 'premium')).toMatch(/amount/);
    expect(issue({ ...valid, premium: '50' }, 'premium')).toMatch(/at least/);
    expect(issue({ ...valid, premium: '99999999999' }, 'premium')).toMatch(/too large/);
  });

  it('checks the issue date', () => {
    expect(issue({ ...valid, issueDate: '' }, 'issueDate')).toMatch(/issue date/);
    expect(issue({ ...valid, issueDate: '2026-02-30' }, 'issueDate')).toMatch(/valid/);
    expect(issue({ ...valid, issueDate: dayOffset(120) }, 'issueDate')).toMatch(/90 days/);
    expect(issue({ ...valid, issueDate: '1980-01-01' }, 'issueDate')).toMatch(/wrong/);
  });

  it('needs the insured’s name only when the owner is not the insured', () => {
    expect(issue({ ...valid, insuredSelf: false, insuredName: '' }, 'insuredName')).toMatch(/full name/);
    expect(policyFormSchema.safeParse({ ...valid, insuredSelf: false, insuredName: 'Ana Cruz' }).success).toBe(true);
  });

  it('requires beneficiary shares to total 100% with whole-number shares', () => {
    const ben = (percent: string, name = 'Ana Cruz') => ({ ...emptyBeneficiary(false), name, percent });
    expect(issue({ ...valid, beneficiaries: [ben('60')] }, 'beneficiaries')).toMatch(/exactly 100/);
    expect(policyFormSchema.safeParse({ ...valid, beneficiaries: [ben('60'), ben('40', 'Leo Cruz')] }).success).toBe(true);
    expect(issue({ ...valid, beneficiaries: [ben('0')] }, 'beneficiaries.0.percent')).toBeTruthy();
    expect(issue({ ...valid, beneficiaries: [ben('33.5')] }, 'beneficiaries.0.percent')).toBeTruthy();
    expect(issue({ ...valid, beneficiaries: [ben('100', '')] }, 'beneficiaries.0.name')).toBeTruthy();
  });

  it('totals primary and secondary beneficiaries separately (as on the insurer report)', () => {
    const ben = (percent: string, designation: 'primary' | 'secondary', name = 'Ana Cruz') => ({ ...emptyBeneficiary(false), name, percent, designation });
    expect(policyFormSchema.safeParse({ ...valid, beneficiaries: [ben('100', 'primary'), ben('100', 'secondary', 'Leo Cruz')] }).success).toBe(true);
    expect(issue({ ...valid, beneficiaries: [ben('100', 'primary'), ben('50', 'secondary', 'Leo Cruz')] }, 'beneficiaries')).toMatch(/Secondary shares total 50%/);
    expect(issue({ ...valid, beneficiaries: [ben('100', 'secondary')] }, 'beneficiaries')).toMatch(/primary/);
  });

  it('accepts riders and funds; a fund needs its value or units × price', () => {
    const rider = { ...emptyRider(), code: 'pptd', description: 'Total & Permanent Disability', sumAssured: '1,000,000' };
    const fund = { ...emptyFund(), fundName: 'Sample Equity Fund', unitBalance: '18,439.75', unitPrice: '1.57' };
    expect(policyFormSchema.safeParse({ ...valid, riders: [rider], funds: [fund] }).success).toBe(true);
    expect(issue({ ...valid, funds: [{ ...fund, unitPrice: '' }] }, 'funds.0.fundValue')).toMatch(/fund value/);
    expect(issue({ ...valid, riders: [{ ...rider, description: '' }] }, 'riders.0.description')).toBeTruthy();
    const input = toPolicyInput({ ...valid, riders: [rider], funds: [{ ...fund, fundValue: '29,032.83' }], paymentMethod: 'token_payment', paidToDate: '2026-10-21' }, 'Maria Santos');
    expect(input.riders?.[0]).toMatchObject({ code: 'pptd', sumAssuredCents: 100_000_000, contractStatus: 'in_force' });
    expect(input.funds?.[0]).toMatchObject({ unitBalance: 18439.75, unitPrice: 1.57, fundValueCents: 2_903_283 });
    expect(input.paidToDate).toBe('2026-10-21');
  });
});

describe('toPolicyInput', () => {
  it('converts pesos to centavos and upper-cases the number', () => {
    const i = toPolicyInput({ ...valid, sumAssured: '1,000,000' }, 'Maria Santos');
    expect(i.premiumCents).toBe(250000);
    expect(i.sumAssuredCents).toBe(100_000_000);
    expect(i.policyNumber).toBe('PL-12345');
    expect(i.insured).toEqual({ name: 'Maria Santos', relationship: 'self' });
  });
});

describe('policy rules (BR-POL-03)', () => {
  it('matches the documented transition table', () => {
    expect(canTransition('pending', 'in_force')).toBe(true);
    expect(canTransition('pending', 'lapsed')).toBe(false);
    expect(canTransition('in_force', 'lapsed')).toBe(true);
    expect(canTransition('lapsed', 'reinstated')).toBe(true);
    expect(canTransition('lapsed', 'in_force')).toBe(false);
    expect(canTransition('cancelled', 'in_force')).toBe(false);
  });
  it('knows active and terminal states', () => {
    expect(isActivePolicy('reinstated')).toBe(true);
    expect(isActivePolicy('lapsed')).toBe(false);
    expect(isTerminalPolicy('declined')).toBe(true);
    expect(isTerminalPolicy('lapsed')).toBe(false);
    expect(Object.keys(ALLOWED_TRANSITIONS)).toHaveLength(8);
  });
  it('normalizes policy numbers', () => expect(normalizePolicyNumber('  pl-1 ')).toBe('PL-1'));
});
