import { beforeEach, describe, expect, it } from 'vitest';
import type { Installment, Payment } from '@/types/domain';
import { addDays, setClock, todayManila } from './manila';
import { annualPremiumCents, balanceCents, daysOverdue, installmentDueDate, installmentStatus, isOverdue } from './premiums';

const pay = (amountCents: number, verified = true): Payment => ({ id: `p${amountCents}${verified}`, date: '2026-11-01', amountCents, method: 'bank_transfer', verified });
const inst = (dueOffset: number, payments: Payment[] = [], waived = false): Installment => ({
  id: 'i1',
  policyId: 'p1',
  ownerId: 'c1',
  installmentNo: 1,
  dueDate: addDays(todayManila(), dueOffset),
  amountCents: 10_000_00,
  payments,
  waived,
});

beforeEach(() => setClock(() => new Date('2026-11-26T02:00:00Z'))); // 10:00 Manila, 26 Nov 2026

describe('installmentStatus — the five premium statuses', () => {
  it('not_yet_due: nothing received, due today or later', () => {
    expect(installmentStatus(inst(0))).toBe('not_yet_due');
    expect(installmentStatus(inst(12))).toBe('not_yet_due');
  });

  it('overdue: nothing received, due date has passed', () => {
    expect(installmentStatus(inst(-1))).toBe('overdue');
    expect(installmentStatus(inst(-40))).toBe('overdue');
  });

  it('paid: fully covered by verified payments', () => {
    expect(installmentStatus(inst(-3, [pay(10_000_00)]))).toBe('paid');
    expect(installmentStatus(inst(-3, [pay(6_000_00), pay(4_000_00)]))).toBe('paid'); // split payments add up
  });

  it('pending_verification: fully covered but a payment is unverified', () => {
    expect(installmentStatus(inst(-3, [pay(10_000_00, false)]))).toBe('pending_verification');
    expect(installmentStatus(inst(2, [pay(6_000_00), pay(4_000_00, false)]))).toBe('pending_verification');
  });

  it('partial: some money received but a balance remains — even when past due', () => {
    expect(installmentStatus(inst(5, [pay(4_000_00)]))).toBe('partial');
    expect(installmentStatus(inst(-5, [pay(4_000_00)]))).toBe('partial');
  });

  it('waived installments count as paid', () => {
    expect(installmentStatus(inst(-30, [], true))).toBe('paid');
  });

  it('overpayment still counts as covered', () => {
    expect(installmentStatus(inst(-1, [pay(12_000_00)]))).toBe('paid');
  });
});

describe('isOverdue / daysOverdue / balance', () => {
  it('a partial payment past due is overdue for the remaining balance', () => {
    const i = inst(-6, [pay(4_000_00)]);
    expect(isOverdue(i)).toBe(true);
    expect(daysOverdue(i)).toBe(6);
    expect(balanceCents(i)).toBe(6_000_00);
  });

  it('due today is not overdue (BR: overdue starts the day after the due date)', () => {
    expect(isOverdue(inst(0))).toBe(false);
    expect(daysOverdue(inst(0))).toBe(0);
  });

  it('fully paid or waived is never overdue', () => {
    expect(isOverdue(inst(-9, [pay(10_000_00)]))).toBe(false);
    expect(isOverdue(inst(-9, [], true))).toBe(false);
  });

  it('balance never goes negative', () => {
    expect(balanceCents(inst(-1, [pay(15_000_00)]))).toBe(0);
  });
});

describe('schedule helpers', () => {
  it('annualizes by mode', () => {
    expect(annualPremiumCents(1_000_00, 'monthly')).toBe(12_000_00);
    expect(annualPremiumCents(3_000_00, 'quarterly')).toBe(12_000_00);
    expect(annualPremiumCents(6_000_00, 'semi_annual')).toBe(12_000_00);
    expect(annualPremiumCents(12_000_00, 'annual')).toBe(12_000_00);
  });

  it('generates due dates by mode, rolling the year', () => {
    expect(installmentDueDate('2026-11-15', 1, 'monthly')).toBe('2026-12-15');
    expect(installmentDueDate('2026-11-15', 2, 'monthly')).toBe('2027-01-15');
    expect(installmentDueDate('2026-11-15', 1, 'quarterly')).toBe('2027-02-15');
    expect(installmentDueDate('2026-11-28', 3, 'monthly')).toBe('2027-02-28');
  });
});
