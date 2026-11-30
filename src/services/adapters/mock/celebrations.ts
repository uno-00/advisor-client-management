// Mock Birthdays & Anniversaries API. Greetings are only ever prepared as drafts that wait for approval (BR-SAFE-02),
// once per person and occasion (BR-DUP). The first policy anniversary is one year after issue (BR-POL-06).
import type { CelebrationsApi } from '@/services/contracts';
import type { CelebrationRow } from '@/types/modules';
import { daysFromToday, nextOccurrence } from '@/lib/manila';
import { isActivePolicy } from '@/lib/policyRules';
import { renderTemplate } from '@/lib/templates';
import { uid } from '@/lib/utils';
import { simulate } from './db';
import { clientById, clientName, invalid, notFound } from './common';
import { getState, pushActivity } from './store';

function allRows(): CelebrationRow[] {
  const s = getState();
  const rows: CelebrationRow[] = [];
  const draftFor = (key: string) => s.drafts.find((d) => d.relatedKey === key && d.status !== 'cancelled' && d.status !== 'rejected');

  s.clients
    .filter((c) => !c.archivedAt && c.status !== 'inactive' && !!c.birthDate)
    .forEach((c) => {
      const occ = nextOccurrence(c.birthDate);
      const key = `birthday:${c.id}:${occ.date}`;
      const d = draftFor(key);
      rows.push({ key, kind: 'birthday', date: occ.date, daysUntil: daysFromToday(occ.date), clientId: c.id, clientName: clientName(c.id), email: c.email, years: occ.count, draftId: d?.id, draftStatus: d?.status });
    });

  s.policies
    .filter((p) => isActivePolicy(p.status))
    .forEach((p) => {
      const c = clientById(p.ownerId);
      if (!c || c.archivedAt) return;
      const occ = nextOccurrence(p.issueDate);
      if (occ.count < 1) return;
      const key = `anniversary:${p.id}:${occ.date}`;
      const d = draftFor(key);
      rows.push({ key, kind: 'anniversary', date: occ.date, daysUntil: daysFromToday(occ.date), clientId: c.id, clientName: clientName(c.id), email: c.email, policyId: p.id, policyNumber: p.policyNumber, productName: p.productName, years: occ.count, draftId: d?.id, draftStatus: d?.status });
    });

  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.clientName.localeCompare(b.clientName));
}

export const mockCelebrations: CelebrationsApi = {
  list: (params = {}) =>
    simulate(() => {
      const q = params.q?.trim().toLowerCase();
      return allRows()
        .filter((r) => !params.type || params.type === 'all' || r.kind === params.type)
        .filter((r) => (params.month ? Number(r.date.slice(5, 7)) === params.month : r.daysUntil <= (params.withinDays ?? 30)))
        .filter((r) => !q || `${r.clientName} ${r.policyNumber ?? ''}`.toLowerCase().includes(q));
    }, 300),

  prepareGreeting: (key) =>
    simulate(() => {
      const s = getState();
      const row = allRows().find((r) => r.key === key);
      if (!row) throw notFound('Birthday or anniversary');
      const existing = s.drafts.find((d) => d.relatedKey === key && d.status !== 'cancelled' && d.status !== 'rejected');
      if (existing) return existing; // idempotent: one greeting per person per occasion
      const client = clientById(row.clientId)!;
      if (!client.email) throw invalid({ email: [`${row.clientName} has no email address. Add one to the client profile first.`] });
      const tpl = s.templates.find((t) => t.category === row.kind) ?? s.templates[0];
      const vars = { first_name: client.firstName, policy_number: row.policyNumber ?? '', advisor_name: s.settings.profile.name };
      const draft = {
        id: uid('draft'),
        clientId: client.id,
        to: client.email,
        subject: renderTemplate(tpl.subject, vars),
        body: renderTemplate(tpl.body, vars),
        status: 'pending_approval' as const,
        source: 'manual' as const,
        kind: row.kind,
        templateId: tpl.id,
        relatedKey: key,
        createdAt: new Date().toISOString(),
      };
      s.drafts.unshift(draft);
      pushActivity('email', `${row.kind === 'birthday' ? 'Birthday' : 'Anniversary'} greeting drafted for ${row.clientName} — awaiting your approval`, client.id);
      return draft;
    }, 300),
};
