// Mock Premium Payments API (BR-PRM). Overdue/partial are derived from dates and amounts, never stored (ADR-06),
// and a late premium never changes the policy's status (BR-PRM-06).
import type { PaymentsApi } from '@/services/contracts';
import type { Installment } from '@/types/domain';
import type { PaymentListParams, PaymentRow, PaymentSummary } from '@/types/modules';
import { daysFromToday, endOfMonth, isValidISODate, startOfMonth, todayManila } from '@/lib/manila';
import { balanceCents, daysOverdue, installmentStatus, isOverdue, paidCents } from '@/lib/premiums';
import { isActivePolicy } from '@/lib/policyRules';
import { validateUpload } from '@/lib/files';
import { formatPeso } from '@/lib/money';
import { uid } from '@/lib/utils';
import { simulate } from './db';
import { clientName, invalid, notFound, paginate, policyById, rule } from './common';
import { getState, pushActivity, pushAudit } from './store';

const STATUS_ORDER = { overdue: 0, partial: 1, pending_verification: 2, not_yet_due: 3, paid: 4 } as const;

function live(): Installment[] {
  const s = getState();
  const active = new Set(s.policies.filter((p) => isActivePolicy(p.status)).map((p) => p.id));
  return s.installments.filter((i) => active.has(i.policyId));
}

function toRow(i: Installment): PaymentRow {
  const p = policyById(i.policyId)!;
  return {
    installmentId: i.id,
    policyId: i.policyId,
    policyNumber: p.policyNumber,
    ownerId: i.ownerId,
    ownerName: clientName(i.ownerId),
    installmentNo: i.installmentNo,
    dueDate: i.dueDate,
    amountCents: i.amountCents,
    paidCents: paidCents(i),
    balanceCents: balanceCents(i),
    status: installmentStatus(i),
    overdue: isOverdue(i),
    daysOverdue: daysOverdue(i),
    payments: i.payments,
  };
}

function filtered(params: PaymentListParams): PaymentRow[] {
  const q = params.q?.trim().toLowerCase();
  const status = params.status ?? 'all';
  const rows = live()
    .map(toRow)
    .filter((r) => status === 'all' || (status === 'overdue' ? r.overdue : r.status === status))
    .filter((r) => !q || `${r.policyNumber} ${r.ownerName}`.toLowerCase().includes(q));
  const dir = params.dir === 'desc' ? -1 : 1;
  const sort = params.sort ?? 'dueDate';
  const cmp = (a: PaymentRow, b: PaymentRow) =>
    sort === 'owner' ? a.ownerName.localeCompare(b.ownerName) : sort === 'amount' ? a.amountCents - b.amountCents : sort === 'status' ? STATUS_ORDER[a.status] - STATUS_ORDER[b.status] : a.dueDate.localeCompare(b.dueDate);
  return rows.sort((a, b) => cmp(a, b) * dir || a.dueDate.localeCompare(b.dueDate) || a.policyNumber.localeCompare(b.policyNumber));
}

function findInstallment(id: string): Installment {
  const i = getState().installments.find((x) => x.id === id);
  if (!i) throw notFound('Installment');
  return i;
}

export const mockPayments: PaymentsApi = {
  list: (params = {}) => simulate(() => paginate(filtered(params), params.page, params.perPage), 300),
  listAll: (params = {}) => simulate(() => filtered(params), 300),

  summary: () =>
    simulate(() => {
      const today = todayManila();
      const from = startOfMonth(today);
      const to = endOfMonth(today);
      const rows = live();
      const counts = { paid: 0, pending_verification: 0, partial: 0, overdue: 0, not_yet_due: 0 };
      rows.forEach((i) => (counts[installmentStatus(i)] += 1));
      const overdue = rows.filter(isOverdue);
      const summary: PaymentSummary = {
        dueThisMonthCents: rows.filter((i) => i.dueDate >= from && i.dueDate <= to).reduce((sum, i) => sum + i.amountCents, 0),
        collectedThisMonthCents: rows.flatMap((i) => i.payments).filter((p) => p.verified && p.date >= from && p.date <= to).reduce((sum, p) => sum + p.amountCents, 0),
        overdueCents: overdue.reduce((sum, i) => sum + balanceCents(i), 0),
        overdueCount: overdue.length,
        counts,
      };
      return summary;
    }, 250),

  record: (installmentId, input) =>
    simulate(() => {
      // A payment settles the oldest unpaid installment of the policy first (same rule as the Laravel API).
      const picked = findInstallment(installmentId);
      const inst =
        getState()
          .installments.filter((i) => i.policyId === picked.policyId && !i.waived && i.dueDate < picked.dueDate && balanceCents(i) > 0)
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0] ?? picked;
      const policy = policyById(inst.policyId)!;
      if (!isActivePolicy(policy.status)) throw rule('BR-PRM-01', 'Payments can only be recorded on In force or Reinstated policies.');
      const e: Record<string, string[]> = {};
      const balance = balanceCents(inst);
      if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) e.amountCents = ['Enter an amount above zero.'];
      else if (input.amountCents > balance) e.amountCents = [balance === 0 ? 'This installment is already fully paid.' : `The amount is more than the balance of ${formatPeso(balance)}.`];
      if (!isValidISODate(input.date)) e.date = ['Enter a valid payment date.'];
      else if (daysFromToday(input.date) > 0) e.date = ['The payment date cannot be in the future.'];
      if ((input.reference ?? '').length > 60) e.reference = ['Keep the reference under 60 characters.'];
      if (input.receipt) {
        const check = validateUpload({ name: input.receipt.name, size: input.receipt.sizeBytes, type: input.receipt.mimeType });
        if (!check.ok) e.receipt = [check.error!];
      }
      if (Object.keys(e).length) throw invalid(e);
      // New payments are unverified until the advisor checks them against the receipt or statement.
      const payment = { id: uid('pay'), date: input.date, amountCents: input.amountCents, method: input.method, reference: input.reference?.trim() || undefined, verified: false, receiptName: input.receipt?.name };
      inst.payments.push(payment);
      pushActivity('payment', `Payment of ${formatPeso(payment.amountCents)} recorded — ${clientName(inst.ownerId)} (${policy.policyNumber})`, inst.ownerId);
      pushAudit('Recorded payment', `${policy.policyNumber} · ${formatPeso(payment.amountCents)}`);
      return payment;
    }, 350),

  verify: (installmentId, paymentId) =>
    simulate(() => {
      const inst = findInstallment(installmentId);
      const pay = inst.payments.find((p) => p.id === paymentId);
      if (!pay) throw notFound('Payment');
      pay.verified = true;
      pushAudit('Verified payment', `${policyById(inst.policyId)?.policyNumber} · ${formatPeso(pay.amountCents)}`);
    }, 250),

  removePayment: (installmentId, paymentId) =>
    simulate(() => {
      const inst = findInstallment(installmentId);
      const pay = inst.payments.find((p) => p.id === paymentId);
      if (!pay) throw notFound('Payment');
      if (pay.verified) throw rule('BR-PRM-04', 'A verified payment is an accounting record and cannot be deleted.');
      inst.payments = inst.payments.filter((p) => p.id !== paymentId);
      pushAudit('Removed unverified payment', `${policyById(inst.policyId)?.policyNumber} · ${formatPeso(pay.amountCents)}`);
    }, 250),
};
