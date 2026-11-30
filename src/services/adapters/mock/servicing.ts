// Mock Servicing APIs: Policy Review, Policy Delivery, After Sales.
import type { AfterSalesApi, DeliveriesApi, ReviewsApi } from '@/services/contracts';
import type { AfterSalesRow, DeliveryRow, ReviewRow } from '@/types/modules';
import { daysFromToday, isValidISODate, todayManila } from '@/lib/manila';
import { isActivePolicy } from '@/lib/policyRules';
import { validateUpload } from '@/lib/files';
import { uid } from '@/lib/utils';
import { simulate } from './db';
import { clientById, clientName, invalid, notFound, policyById, rule } from './common';
import { getState, pushActivity } from './store';

const touch = (clientId: string) => {
  const c = clientById(clientId);
  if (c) c.lastContactedAt = todayManila();
};

/* ------------------------------ Policy Review ------------------------------ */
const reviewOverdue = (r: { status: string; dueDate: string; scheduledDate?: string }) => (r.status === 'to_schedule' || r.status === 'scheduled') && (r.scheduledDate ?? r.dueDate) < todayManila();

function toReviewRow(r: ReturnType<typeof getState>['reviews'][number]): ReviewRow {
  const p = policyById(r.policyId);
  return { ...r, clientName: clientName(r.clientId), policyNumber: p?.policyNumber ?? '—', productName: p?.productName ?? '', overdue: reviewOverdue(r) };
}

function findReview(id: string) {
  const r = getState().reviews.find((x) => x.id === id);
  if (!r) throw notFound('Review');
  return r;
}

export const mockReviews: ReviewsApi = {
  list: (params = {}) =>
    simulate(() => {
      const q = params.q?.trim().toLowerCase();
      const status = params.status ?? 'all';
      const open = (x: ReviewRow) => x.status === 'to_schedule' || x.status === 'scheduled';
      return getState()
        .reviews.map(toReviewRow)
        .filter((r) => status === 'all' || (status === 'overdue' ? r.overdue : r.status === status))
        .filter((r) => !q || `${r.clientName} ${r.policyNumber} ${r.productName}`.toLowerCase().includes(q))
        .sort((a, b) => Number(open(b)) - Number(open(a)) || (open(a) ? (a.scheduledDate ?? a.dueDate).localeCompare(b.scheduledDate ?? b.dueDate) : b.dueDate.localeCompare(a.dueDate)));
    }, 300),

  create: ({ policyId, dueDate }) =>
    simulate(() => {
      const s = getState();
      const p = policyById(policyId);
      if (!p) throw invalid({ policyId: ['Choose a policy.'] });
      if (!isActivePolicy(p.status)) throw invalid({ policyId: ['Reviews are for In force or Reinstated policies.'] });
      if (!isValidISODate(dueDate)) throw invalid({ dueDate: ['Enter a valid date.'] });
      if (s.reviews.some((r) => r.policyId === policyId && (r.status === 'to_schedule' || r.status === 'scheduled'))) throw invalid({ policyId: ['This policy already has an open review.'] });
      const review = { id: uid('rv'), policyId, clientId: p.ownerId, dueDate, status: 'to_schedule' as const };
      s.reviews.unshift(review);
      return { id: review.id };
    }, 300),

  schedule: (id, date) =>
    simulate(() => {
      const r = findReview(id);
      if (r.status !== 'to_schedule' && r.status !== 'scheduled') throw rule('BR-REV-01', 'Only open reviews can be scheduled.');
      if (!isValidISODate(date)) throw invalid({ date: ['Enter a valid date.'] });
      if (daysFromToday(date) < 0) throw invalid({ date: ['Choose today or a future date.'] });
      r.status = 'scheduled';
      r.scheduledDate = date;
      pushActivity('task', `Policy review scheduled with ${clientName(r.clientId)}`, r.clientId);
    }, 250),

  complete: (id, input) =>
    simulate(() => {
      const r = findReview(id);
      if (r.status !== 'to_schedule' && r.status !== 'scheduled') throw rule('BR-REV-01', 'Only open reviews can be completed.');
      const outcome = input.outcome.trim();
      const e: Record<string, string[]> = {};
      if (outcome.length < 3 || outcome.length > 100) e.outcome = ['Describe the outcome in 3–100 characters.'];
      if ((input.notes ?? '').length > 1000) e.notes = ['Notes are limited to 1,000 characters.'];
      if (Object.keys(e).length) throw invalid(e);
      r.status = 'completed';
      r.completedDate = todayManila();
      r.outcome = outcome;
      r.notes = input.notes?.trim() || undefined;
      touch(r.clientId);
      pushActivity('task', `Completed policy review with ${clientName(r.clientId)}`, r.clientId);
    }, 300),

  skip: (id, reason) =>
    simulate(() => {
      const r = findReview(id);
      if (r.status === 'completed') throw rule('BR-REV-01', 'A completed review cannot be skipped.');
      if (reason.trim().length < 5) throw invalid({ reason: ['Give a reason (at least 5 characters).'] });
      r.status = 'skipped';
      r.notes = reason.trim();
    }, 250),

  reopen: (id) =>
    simulate(() => {
      const r = findReview(id);
      if (r.status !== 'completed' && r.status !== 'skipped') throw rule('BR-REV-01', 'Only completed or skipped reviews can be reopened.');
      r.status = 'to_schedule';
      r.scheduledDate = undefined;
      r.completedDate = undefined;
      r.outcome = undefined;
    }, 250),
};

/* ------------------------------ Policy Delivery ------------------------------ */
function toDeliveryRow(d: ReturnType<typeof getState>['deliveries'][number]): DeliveryRow {
  const p = policyById(d.policyId);
  return { ...d, clientName: clientName(d.clientId), policyNumber: p?.policyNumber ?? '—', productName: p?.productName ?? '' };
}

function findDelivery(id: string) {
  const d = getState().deliveries.find((x) => x.id === id);
  if (!d) throw notFound('Delivery');
  return d;
}

export const mockDeliveries: DeliveriesApi = {
  list: (params = {}) =>
    simulate(() => {
      const q = params.q?.trim().toLowerCase();
      const order = { for_delivery: 0, scheduled: 1, delivered: 2, signed_returned: 3 } as const;
      return getState()
        .deliveries.map(toDeliveryRow)
        .filter((d) => !params.status || params.status === 'all' || d.status === params.status)
        .filter((d) => !q || `${d.clientName} ${d.policyNumber}`.toLowerCase().includes(q))
        .sort((a, b) => order[a.status] - order[b.status] || (a.scheduledDate ?? '9999').localeCompare(b.scheduledDate ?? '9999'));
    }, 300),

  schedule: (id, { date, method }) =>
    simulate(() => {
      const d = findDelivery(id);
      if (d.status !== 'for_delivery' && d.status !== 'scheduled') throw rule('BR-DLV-01', 'Only policies still waiting for delivery can be scheduled.');
      if (!isValidISODate(date)) throw invalid({ date: ['Enter a valid date.'] });
      if (daysFromToday(date) < 0) throw invalid({ date: ['Choose today or a future date.'] });
      d.status = 'scheduled';
      d.scheduledDate = date;
      d.method = method;
      pushActivity('policy', `Delivery scheduled for ${clientName(d.clientId)}`, d.clientId);
    }, 250),

  markDelivered: (id, date) =>
    simulate(() => {
      const d = findDelivery(id);
      if (d.status !== 'for_delivery' && d.status !== 'scheduled') throw rule('BR-DLV-01', 'This policy is already delivered.');
      if (!isValidISODate(date)) throw invalid({ date: ['Enter a valid date.'] });
      if (daysFromToday(date) > 0) throw invalid({ date: ['The delivery date cannot be in the future.'] });
      d.status = 'delivered';
      d.deliveredDate = date;
      touch(d.clientId);
      pushActivity('policy', `Policy delivered to ${clientName(d.clientId)}`, d.clientId);
    }, 300),

  attachSigned: (id, file) =>
    simulate(() => {
      const d = findDelivery(id);
      if (d.status !== 'delivered' && d.status !== 'signed_returned') throw rule('BR-DLV-02', 'Mark the policy as delivered before attaching the signed acknowledgement.');
      const check = validateUpload({ name: file.name, size: file.sizeBytes, type: file.mimeType });
      if (!check.ok) throw invalid({ file: [check.error!] });
      d.status = 'signed_returned';
      d.signedDocumentName = file.name;
    }, 350),
};

/* ------------------------------ After Sales ------------------------------ */
function toAfterRow(a: ReturnType<typeof getState>['afterSales'][number]): AfterSalesRow {
  return { ...a, clientName: clientName(a.clientId), policyNumber: a.policyId ? policyById(a.policyId)?.policyNumber : undefined, overdue: a.status === 'open' && a.dueDate < todayManila() };
}

function findAfter(id: string) {
  const a = getState().afterSales.find((x) => x.id === id);
  if (!a) throw notFound('After-sales record');
  return a;
}

export const mockAfterSales: AfterSalesApi = {
  list: (params = {}) =>
    simulate(() => {
      const q = params.q?.trim().toLowerCase();
      const status = params.status ?? 'all';
      return getState()
        .afterSales.map(toAfterRow)
        .filter((a) => status === 'all' || (status === 'overdue' ? a.overdue : a.status === status))
        .filter((a) => !q || `${a.clientName} ${a.policyNumber ?? ''}`.toLowerCase().includes(q))
        .sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open') || (a.status === 'open' ? a.dueDate.localeCompare(b.dueDate) : b.dueDate.localeCompare(a.dueDate)));
    }, 300),

  create: (input) =>
    simulate(() => {
      const s = getState();
      const e: Record<string, string[]> = {};
      const client = clientById(input.clientId);
      if (!client || client.archivedAt) e.clientId = ['Choose a client.'];
      if (input.policyId) {
        const p = policyById(input.policyId);
        if (!p || p.ownerId !== input.clientId) e.policyId = ['That policy does not belong to this client.'];
      }
      if (!isValidISODate(input.dueDate)) e.dueDate = ['Enter a valid date.'];
      else if (daysFromToday(input.dueDate) > 365) e.dueDate = ['The date is more than a year away.'];
      if ((input.notes ?? '').length > 500) e.notes = ['Notes are limited to 500 characters.'];
      if (Object.keys(e).length) throw invalid(e);
      const rec = { id: uid('as'), clientId: input.clientId, policyId: input.policyId || undefined, type: input.type, status: 'open' as const, dueDate: input.dueDate, notes: input.notes?.trim() || undefined };
      s.afterSales.unshift(rec);
      pushActivity('client', `After-sales follow-up added for ${clientName(input.clientId)}`, input.clientId);
      return { id: rec.id };
    }, 300),

  complete: (id, notes) =>
    simulate(() => {
      const a = findAfter(id);
      if (a.status === 'done') throw rule('BR-AFS-01', 'This follow-up is already done.');
      if ((notes ?? '').length > 500) throw invalid({ notes: ['Notes are limited to 500 characters.'] });
      a.status = 'done';
      a.completedDate = todayManila();
      if (notes?.trim()) a.notes = notes.trim();
      touch(a.clientId);
    }, 250),

  reopen: (id) =>
    simulate(() => {
      const a = findAfter(id);
      a.status = 'open';
      a.completedDate = undefined;
    }, 200),

  remove: (id) =>
    simulate(() => {
      findAfter(id);
      const s = getState();
      s.afterSales = s.afterSales.filter((a) => a.id !== id);
    }, 200),
};
