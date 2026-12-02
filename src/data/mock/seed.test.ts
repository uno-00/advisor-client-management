import { beforeEach, describe, expect, it } from 'vitest';
import { daysFromToday, setClock } from '@/lib/manila';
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
      installments: s.installments, tasks: s.tasks, opportunities: s.opportunities, appointments: s.appointments,
      afterSales: s.afterSales, newBusiness: s.newBusiness, lapseFollowUps: s.lapseFollowUps, templates: s.templates, drafts: s.drafts,
      imports: s.imports, backups: s.backups, audit: s.audit,
    })) {
      expect(list.length, name).toBeGreaterThan(0);
    }
  });

  it('every record points at a client and policy that exist', () => {
    s.afterSales.forEach((a) => { expect(clientIds.has(a.clientId)).toBe(true); expect(policyIds.has(a.policyId!)).toBe(true); });
    s.newBusiness.forEach((n) => expect(clientIds.has(n.clientId)).toBe(true));
    s.drafts.forEach((d) => expect(clientIds.has(d.clientId)).toBe(true));
    const inst = new Set(s.installments.map((i) => i.id));
    s.lapseFollowUps.forEach((f) => expect(inst.has(f.installmentId)).toBe(true));
  });

  it('ids are unique within each collection', () => {
    for (const list of [s.appointments, s.afterSales, s.newBusiness, s.lapseFollowUps, s.drafts, s.templates, s.policies, s.clients]) {
      expect(distinct(list.map((x) => x.id))).toBe(list.length);
    }
  });

  it('shows a realistic mix of statuses in every workflow module', () => {
    expect(distinct(s.afterSales.map((a) => a.stage))).toBe(4);
    expect(distinct(s.afterSales.filter((a) => a.type === 'policy_delivery').map((a) => a.stage))).toBe(4);
    expect(distinct(s.appointments.map((a) => a.type))).toBeGreaterThanOrEqual(3);
    expect(distinct(s.newBusiness.map((n) => n.stage))).toBeGreaterThanOrEqual(5);
    expect(distinct(s.drafts.map((d) => d.status))).toBeGreaterThanOrEqual(5);
    expect(distinct(s.opportunities.map((o) => o.stage))).toBe(8);
  });

  it('has an appointment needing an update, overdue premiums at/after the lapse threshold, and pending approvals to act on', () => {
    expect(s.appointments.some((a) => !a.completed && daysFromToday(a.date) < 0)).toBe(true);
    expect(s.installments.some((i) => isOverdue(i) && daysOverdue(i) >= 5)).toBe(true);
    expect(s.drafts.filter((d) => d.status === 'pending_approval').length).toBeGreaterThanOrEqual(5);
  });

  it('completed follow-ups carry a date; sent emails carry a sent time; nothing is sent without approval first', () => {
    s.afterSales.filter((a) => a.stage === 'completed').forEach((a) => expect(a.completedDate).toBeTruthy());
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
    expect(again.afterSales).toEqual(s.afterSales);
    expect(again.newBusiness).toEqual(s.newBusiness);
    expect(again.drafts.map((d) => d.subject)).toEqual(s.drafts.map((d) => d.subject));
  });
});
