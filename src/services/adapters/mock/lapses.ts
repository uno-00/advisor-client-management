// Mock Anticipated Lapses API. Flag-only (BR-SAFE-01): nothing here ever changes a policy's status.
// A policy appears once an installment is unpaid for the configured number of days (default 5, BR-LAP-02); it becomes
// "critical" within 7 days of the end of the grace period (31 days, pending confirmation).
import type { LapsesApi } from '@/services/contracts';
import type { LapseRow } from '@/types/modules';
import { daysFromToday, isValidISODate, todayManila } from '@/lib/manila';
import { balanceCents, daysOverdue, isOverdue, owesPremiums } from '@/lib/premiums';
import { isActivePolicy } from '@/lib/policyRules';
import { uid } from '@/lib/utils';
import { simulate } from './db';
import { clientById, clientName, invalid, notFound, policyById } from './common';
import { getState, pushActivity } from './store';

export const GRACE_DAYS = 31;
export const CRITICAL_AT_DAYS = GRACE_DAYS - 7;

export function lapseRows(): LapseRow[] {
  const s = getState();
  const threshold = s.settings.automation.lapseThresholdDays;
  const today = todayManila();
  const byPolicy = new Map<string, typeof s.installments>();
  s.installments.filter((i) => isOverdue(i) && daysOverdue(i) >= threshold).forEach((i) => byPolicy.set(i.policyId, [...(byPolicy.get(i.policyId) ?? []), i]));

  const rows: LapseRow[] = [];
  byPolicy.forEach((insts, policyId) => {
    const policy = policyById(policyId);
    if (!policy || !isActivePolicy(policy.status) || !owesPremiums(policy)) return;
    const oldest = [...insts].sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
    const owner = clientById(policy.ownerId);
    const followUps = s.lapseFollowUps.filter((f) => f.policyId === policyId).sort((a, b) => b.at.localeCompare(a.at));
    const last = followUps[0];
    const pending = s.drafts.find((d) => d.relatedInstallmentId === oldest.id && d.status === 'pending_approval');
    const days = daysOverdue(oldest);
    rows.push({
      policyId,
      policyNumber: policy.policyNumber,
      productName: policy.productName,
      ownerId: policy.ownerId,
      ownerName: clientName(policy.ownerId),
      ownerPhone: owner?.phone ?? '',
      installmentId: oldest.id,
      dueDate: oldest.dueDate,
      daysOverdue: days,
      balanceCents: insts.reduce((sum, i) => sum + balanceCents(i), 0),
      overdueCount: insts.length,
      risk: days >= CRITICAL_AT_DAYS ? 'critical' : 'anticipated',
      lastFollowUp: last,
      promisedDate: last?.promisedDate && last.promisedDate >= today ? last.promisedDate : undefined,
      pendingDraftId: pending?.id,
    });
  });
  return rows.sort((a, b) => b.daysOverdue - a.daysOverdue || a.policyNumber.localeCompare(b.policyNumber));
}

export const mockLapses: LapsesApi = {
  list: (params = {}) =>
    simulate(() => {
      const q = params.q?.trim().toLowerCase();
      return lapseRows()
        .filter((r) => !params.risk || params.risk === 'all' || r.risk === params.risk)
        .filter((r) => !q || `${r.policyNumber} ${r.ownerName}`.toLowerCase().includes(q));
    }, 300),

  followUps: (installmentId) =>
    simulate(() => {
      const inst = getState().installments.find((i) => i.id === installmentId);
      if (!inst) throw notFound('Installment');
      return getState().lapseFollowUps.filter((f) => f.policyId === inst.policyId).sort((a, b) => b.at.localeCompare(a.at));
    }, 150),

  addFollowUp: (installmentId, input) =>
    simulate(() => {
      const s = getState();
      const inst = s.installments.find((i) => i.id === installmentId);
      if (!inst) throw notFound('Installment');
      const e: Record<string, string[]> = {};
      const note = input.note.trim();
      if (note.length < 3) e.note = ['Write a short note (at least 3 characters).'];
      else if (note.length > 500) e.note = ['Notes are limited to 500 characters.'];
      if (input.promisedDate) {
        if (!isValidISODate(input.promisedDate)) e.promisedDate = ['Enter a valid date.'];
        else if (daysFromToday(input.promisedDate) < 0) e.promisedDate = ['The promised date cannot be in the past.'];
        else if (daysFromToday(input.promisedDate) > 60) e.promisedDate = ['The promised date is more than 60 days away.'];
      }
      if (Object.keys(e).length) throw invalid(e);
      const entry = { id: uid('lf'), installmentId, policyId: inst.policyId, clientId: inst.ownerId, at: new Date().toISOString(), channel: input.channel, note, promisedDate: input.promisedDate || undefined };
      s.lapseFollowUps.unshift(entry);
      const client = clientById(inst.ownerId);
      if (client) client.lastContactedAt = todayManila();
      pushActivity('client', `Premium follow-up (${input.channel}) with ${clientName(inst.ownerId)}`, inst.ownerId);
      return entry;
    }, 300),
};
