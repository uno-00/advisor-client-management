// Premium rules (BR-PRM). Pure functions: the mock API and, later, the UI formatters share them.
import { addMonths, daysFromToday } from './manila';
import type { Installment, PaymentMode, PremiumStatus } from '@/types/domain';

// `single` (Single Pay Premium) is paid once at issue: it never gets a premium schedule (see owesPremiums).
export const MODE_MONTHS: Record<PaymentMode, number> = { monthly: 1, quarterly: 3, semi_annual: 6, annual: 12, single: 12 };
export const MODE_PER_YEAR: Record<PaymentMode, number> = { monthly: 12, quarterly: 4, semi_annual: 2, annual: 1, single: 1 };
export const MODE_LABEL: Record<PaymentMode, string> = { monthly: 'Monthly', quarterly: 'Quarterly', semi_annual: 'Semi-annual', annual: 'Annual', single: 'Single Pay Premium' };

/** Annualized premium (APE) in centavos for one installment amount at a given mode. A single premium counts at 10%. */
export const annualPremiumCents = (installmentCents: number, mode: PaymentMode) => (mode === 'single' ? Math.floor(installmentCents / 10) : installmentCents * MODE_PER_YEAR[mode]);

/** Premiums are still expected: an active policy that is not fully paid, not premium-waived and not single pay (same rule as the Laravel Policy::owesPremiums). */
export const owesPremiums = (p: { mode: PaymentMode; premiumStatus?: string }) => p.mode !== 'single' && p.premiumStatus !== 'fully_paid' && p.premiumStatus !== 'waived';

/** Due date of the n-th installment (0-based) from the policy's first due date. Day is clamped to ≤ 28 by the caller. */
export const installmentDueDate = (firstDue: string, index: number, mode: PaymentMode) => addMonths(firstDue, index * MODE_MONTHS[mode]);

export const paidCents = (i: Pick<Installment, 'payments'>) => i.payments.reduce((s, p) => s + p.amountCents, 0);
export const verifiedCents = (i: Pick<Installment, 'payments'>) => i.payments.filter((p) => p.verified).reduce((s, p) => s + p.amountCents, 0);
export const balanceCents = (i: Installment) => Math.max(0, i.amountCents - paidCents(i));

/** True when a balance remains and the due date has passed (includes partially paid installments). */
export const isOverdue = (i: Installment) => !i.waived && paidCents(i) < i.amountCents && daysFromToday(i.dueDate) < 0;

/**
 * Display status for a premium installment (the five statuses in the spec).
 * Overdue is *derived* from the due date, never stored (ADR-06), and never changes the policy's status (BR-PRM-06).
 *  - paid:                 fully covered by verified payments (or waived)
 *  - pending_verification: fully covered, but at least one payment is not yet verified
 *  - partial:              some money received, balance remains (use isOverdue() to see whether it is also late)
 *  - overdue:              past the due date with nothing received
 *  - not_yet_due:          nothing received, due today or later
 */
export function installmentStatus(i: Installment): PremiumStatus {
  if (i.waived) return 'paid';
  const paid = paidCents(i);
  if (paid >= i.amountCents) return verifiedCents(i) >= i.amountCents ? 'paid' : 'pending_verification';
  if (paid > 0) return 'partial';
  return daysFromToday(i.dueDate) < 0 ? 'overdue' : 'not_yet_due';
}

/** Whole days a balance has been outstanding (0 when not overdue). */
export const daysOverdue = (i: Installment) => (isOverdue(i) ? -daysFromToday(i.dueDate) : 0);
