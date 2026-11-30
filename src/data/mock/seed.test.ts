import { beforeEach, describe, expect, it } from 'vitest';
import { setClock } from '@/lib/manila';
import { isOverdue, daysOverdue } from '@/lib/premiums';
import { buildSeed } from './seed';

// Fixed clock *before* the describe block builds its seed (it runs at collection time, ahead of beforeEach),
// so the comparison below does not depend on the real date.
setClock(() => new Date('2026-11-26T02:00:00Z'));
beforeEach(() => setClock(() => new Date('2026-11-26T02:00:00Z')));

const distinct = <T,>(xs: T[]) => new Set(xs).size;

describe('mock seed covers every module with consistent data', () => {
  const s = buildSeed();
  const clientIds = new Set(s.clients.map((c) => c.id));
  const policyIds = new Set(s.policies.map((p) => p.id));

  it('has data for each module', () => {
    expect(s.clients.length).toBe(120);
    expect(s.policies.length).toBeGreaterThan(100);
    for (const [name, list] of Object.entries({
      installments: s.installments, tasks: s.tasks, opportunities: s.opportunities, reviews: s.reviews, deliveries: s.deliveries,
      afterSales: s.afterSales, newBusiness: s.newBusiness, lapseFollowUps: s.lapseFollowUps, templates: s.templates, drafts: s.drafts,
      imports: s.imports, backups: s.backups, audit: s.audit,
    })) {
      expect(list.length, name).toBeGreaterThan(0);
    }
  });

  it('every record points at a client and policy that exist', () => {
    s.reviews.forEach((r) => { expect(clientIds.has(r.clientId)).toBe(true); expect(policyIds.has(r.policyId)).toBe(true); });
    s.deliveries.forEach((d) => { expect(clientIds.has(d.clientId)).toBe(true); expect(policyIds.has(d.policyId)).toBe(true); });
    s.afterSales.forEach((a) => { expect(clientIds.has(a.clientId)).toBe(true); expect(policyIds.has(a.policyId!)).toBe(true); });
    s.newBusiness.forEach((n) => expect(clientIds.has(n.clientId)).toBe(true));
    s.drafts.forEach((d) => expect(clientIds.has(d.clientId)).toBe(true));
    const inst = new Set(s.installments.map((i) => i.id));
    s.lapseFollowUps.forEach((f) => expect(inst.has(f.installmentId)).toBe(true));
  });

  it('ids are unique within each collection', () => {
    for (const list of [s.reviews, s.deliveries, s.afterSales, s.newBusiness, s.lapseFollowUps, s.drafts, s.templates, s.policies, s.clients]) {
      expect(distinct(list.map((x) => x.id))).toBe(list.length);
    }
  });

  it('shows a realistic mix of statuses in every workflow module', () => {
    expect(distinct(s.reviews.map((r) => r.status))).toBeGreaterThanOrEqual(3);
    expect(distinct(s.deliveries.map((d) => d.status))).toBe(4);
    expect(distinct(s.afterSales.map((a) => a.status))).toBe(2);
    expect(distinct(s.newBusiness.map((n) => n.stage))).toBeGreaterThanOrEqual(5);
    expect(distinct(s.drafts.map((d) => d.status))).toBeGreaterThanOrEqual(5);
    expect(distinct(s.opportunities.map((o) => o.stage))).toBe(8);
  });

  it('has overdue reviews, overdue premiums at/after the lapse threshold, and pending approvals to act on', () => {
    expect(s.reviews.some((r) => r.status !== 'completed' && r.dueDate < '2026-11-26')).toBe(true);
    expect(s.installments.some((i) => isOverdue(i) && daysOverdue(i) >= 5)).toBe(true);
    expect(s.drafts.filter((d) => d.status === 'pending_approval').length).toBeGreaterThanOrEqual(5);
  });

  it('signed deliveries carry a document name; sent emails carry a sent time; nothing is sent without approval first', () => {
    s.deliveries.filter((d) => d.status === 'signed_returned').forEach((d) => expect(d.signedDocumentName).toBeTruthy());
    s.drafts.filter((d) => d.status === 'sent').forEach((d) => expect(d.sentAt).toBeTruthy());
    s.drafts.filter((d) => d.status === 'pending_approval').forEach((d) => expect(d.sentAt).toBeUndefined());
  });

  it('uses only synthetic contact details and keeps the safety defaults', () => {
    s.clients.forEach((c) => expect(c.email).toMatch(/@example\.test$/));
    expect(s.settings.automation.requireApproval).toBe(true);
    expect(s.settings.automation.lapseThresholdDays).toBe(5);
    expect(s.settings.automation.premiumReminders.days).toEqual([30, 15, 7, 0]);
  });

  it('is deterministic', () => {
    const again = buildSeed();
    expect(again.reviews).toEqual(s.reviews);
    expect(again.newBusiness).toEqual(s.newBusiness);
    expect(again.drafts.map((d) => d.subject)).toEqual(s.drafts.map((d) => d.subject));
  });
});
