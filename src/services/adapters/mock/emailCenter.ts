// Mock Email Center. Nothing is ever sent without the advisor's approval (BR-SAFE-02, BR-EML-01), and in Stage A
// "send" is a simulation: no email leaves this computer.
import type { EmailApi } from '@/services/contracts';
import type { Client, ClientDocument, EmailDraft } from '@/types/domain';
import type { ComposeInput, ConversationItem, DraftRow, MessageThread, TemplateInput } from '@/types/modules';
import { todayManila, normalizeScheduleAt, nowManilaMinute } from '@/lib/manila';
import { formatPeso } from '@/lib/money';
import { balanceCents } from '@/lib/premiums';
import { isActivePolicy } from '@/lib/policyRules';
import { renderTemplate, unknownPlaceholders } from '@/lib/templates';
import { formatDate, uid } from '@/lib/utils';
import { simulate } from './db';
import { clientById, clientName, invalid, notFound, rule } from './common';
import { getState, pushActivity, pushAudit } from './store';

const TEMPLATE_CATEGORIES = ['birthday', 'anniversary', 'premium_reminder', 'policy_review', 'delivery', 'after_sales', 'general'];

const toRow = (d: EmailDraft): DraftRow => ({ ...d, clientName: clientName(d.clientId) });

function checkText(subject: string, body: string): Record<string, string[]> {
  const e: Record<string, string[]> = {};
  if (!subject.trim()) e.subject = ['Enter a subject.'];
  else if (subject.length > 150) e.subject = ['Keep the subject under 150 characters.'];
  if (!body.trim()) e.body = ['Write the message.'];
  else if (body.length > 5000) e.body = ['Keep the message under 5,000 characters.'];
  const unknown = unknownPlaceholders(`${subject}\n${body}`);
  if (unknown.length && !e.body) e.body = [`Unknown placeholder: ${unknown.map((u) => `{{${u}}}`).join(', ')}.`];
  return e;
}

/** Values for the policy-related placeholders: the client's next unpaid installment, else their first active policy. */
function policyVars(client: Client) {
  const s = getState();
  const active = s.policies.filter((p) => p.ownerId === client.id && isActivePolicy(p.status));
  const ids = new Set(active.map((p) => p.id));
  const unpaid = s.installments.filter((i) => ids.has(i.policyId) && balanceCents(i) > 0 && !i.waived).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  const policy = unpaid ? active.find((p) => p.id === unpaid.policyId) : active[0];
  if (!policy) return null;
  return { policy_number: policy.policyNumber, due_date: unpaid ? formatDate(unpaid.dueDate) : '', amount: formatPeso(unpaid ? balanceCents(unpaid) : policy.premiumCents) };
}

function find(id: string): EmailDraft {
  const d = getState().drafts.find((x) => x.id === id);
  if (!d) throw notFound('Draft');
  return d;
}

const needsPending = (d: EmailDraft) => {
  if (d.status !== 'pending_approval') throw rule('BR-EML-01', 'Only drafts waiting for approval can be changed this way.');
};

export const mockEmailCenter: Omit<EmailApi, 'prepareReminderDraft'> = {
  drafts: (params = {}) =>
    simulate(() => {
      const q = params.q?.trim().toLowerCase();
      return getState()
        .drafts.map(toRow)
        .filter((d) => !params.status || params.status === 'all' || d.status === params.status)
        .filter((d) => !q || `${d.clientName} ${d.subject}`.toLowerCase().includes(q))
        .sort((a, b) => (b.sentAt ?? b.createdAt).localeCompare(a.sentAt ?? a.createdAt));
    }, 300),

  compose: (input: ComposeInput) =>
    simulate(() => {
      const s = getState();
      const e = checkText(input.subject, input.body);
      if (!input.clientIds.length) e.clientIds = ['Choose at least one recipient.'];
      else if (input.clientIds.length > 50) e.clientIds = ['Choose at most 50 recipients at a time.'];
      const at = input.scheduledFor ? normalizeScheduleAt(input.scheduledFor) : null;
      if (input.scheduledFor) {
        if (!at) e.scheduledFor = ['Enter a valid date and time.'];
        else if (at < nowManilaMinute()) e.scheduledFor = ['Choose a date and time that has not passed yet.'];
      }
      const recipients = [...new Set(input.clientIds)].map((id) => clientById(id));
      if (!e.clientIds) {
        const missing = recipients.filter((c) => !c || c.archivedAt || !c.email).map((c) => (c ? `${c.firstName} ${c.lastName}` : 'Unknown'));
        if (missing.length) e.clientIds = [`No email address: ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}.`];
      }
      const usesPolicyVars = /{{\s*(policy_number|due_date|amount)\s*}}/.test(`${input.subject}\n${input.body}`);
      if (!e.clientIds && usesPolicyVars) {
        const none = recipients.filter((c) => c && !policyVars(c)).map((c) => `${c!.firstName} ${c!.lastName}`);
        if (none.length) e.body = [`These recipients have no active policy for the policy placeholders: ${none.slice(0, 3).join(', ')}${none.length > 3 ? '…' : ''}.`];
      }
      if (Object.keys(e).length) throw invalid(e);

      const created: EmailDraft[] = recipients.map((c) => {
        const vars = { first_name: c!.firstName, advisor_name: s.settings.profile.name, ...(policyVars(c!) ?? {}) };
        return {
          id: uid('draft'),
          clientId: c!.id,
          to: c!.email,
          subject: renderTemplate(input.subject, vars).trim(),
          body: renderTemplate(input.body, vars),
          status: 'pending_approval' as const,
          source: 'manual' as const,
          kind: input.kind ?? 'general',
          templateId: input.templateId,
          scheduledFor: at ?? undefined,
          createdAt: new Date().toISOString(),
        };
      });
      s.drafts.unshift(...created);
      pushActivity('email', `${created.length} ${created.length === 1 ? 'email' : 'emails'} drafted — awaiting your approval`);
      return created.map(toRow);
    }, 400),

  updateDraft: (id, input) =>
    simulate(() => {
      const d = find(id);
      needsPending(d);
      const e = checkText(input.subject, input.body);
      if (Object.keys(e).length) throw invalid(e);
      d.subject = input.subject.trim();
      d.body = input.body;
    }, 250),

  approve: (id, opts) =>
    simulate(() => {
      const d = find(id);
      needsPending(d);
      if (!d.to) throw invalid({ to: ['This client has no email address.'] });
      if (opts?.scheduledFor) {
        const at = normalizeScheduleAt(opts.scheduledFor);
        if (!at) throw invalid({ scheduledFor: ['Enter a valid date and time.'] });
        if (at < nowManilaMinute()) throw invalid({ scheduledFor: ['Choose a date and time that has not passed yet.'] });
        d.scheduledFor = at;
      }
      d.status = 'approved';
      pushAudit('Approved email draft', d.subject);
    }, 250),

  reject: (id, reason) =>
    simulate(() => {
      const d = find(id);
      needsPending(d);
      d.status = 'rejected';
      d.rejectedReason = reason?.trim() || undefined;
      pushAudit('Rejected email draft', d.subject);
    }, 200),

  cancel: (id) =>
    simulate(() => {
      const d = find(id);
      if (d.status !== 'pending_approval' && d.status !== 'approved') throw rule('BR-EML-01', 'Only drafts that have not been sent can be cancelled.');
      d.status = 'cancelled';
      pushAudit('Cancelled email draft', d.subject);
    }, 200),

  send: (id) =>
    simulate(() => {
      const d = find(id);
      if (d.status !== 'approved') throw rule('BR-SAFE-02', 'An email can only be sent after you have approved it.');
      d.status = 'sent';
      d.sentAt = new Date().toISOString();
      const c = clientById(d.clientId);
      if (c) c.lastContactedAt = todayManila();
      pushActivity('email', `Email sent to ${clientName(d.clientId)}: ${d.subject}`, d.clientId);
      pushAudit('Sent email (simulated)', d.subject);
    }, 400),

  templates: () => simulate(() => [...getState().templates].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)), 200),

  saveTemplate: (input: TemplateInput) =>
    simulate(() => {
      const s = getState();
      const e = checkText(input.subject, input.body);
      const name = input.name.trim();
      if (name.length < 2 || name.length > 60) e.name = ['Name the template (2–60 characters).'];
      else if (s.templates.some((t) => t.id !== input.id && t.name.toLowerCase() === name.toLowerCase())) e.name = ['A template with this name already exists.'];
      if (!TEMPLATE_CATEGORIES.includes(input.category)) e.category = ['Choose a category.'];
      if (Object.keys(e).length) throw invalid(e);
      const existing = input.id ? s.templates.find((t) => t.id === input.id) : undefined;
      if (input.id && !existing) throw notFound('Template');
      if (existing) {
        Object.assign(existing, { name, category: input.category, subject: input.subject.trim(), body: input.body });
        return existing;
      }
      const tpl = { id: uid('tpl'), name, category: input.category, subject: input.subject.trim(), body: input.body };
      s.templates.push(tpl);
      return tpl;
    }, 300),

  removeTemplate: (id) =>
    simulate(() => {
      const s = getState();
      if (!s.templates.some((t) => t.id === id)) throw notFound('Template');
      s.templates = s.templates.filter((t) => t.id !== id);
    }, 200),

  // Demo mode: no mailbox is read, so there are no replies; a client's emails still show as conversations.
  replies: () => simulate(() => ({ rows: [], unread: 0, mailbox: { configured: false } }), 200),
  markReplyRead: () => simulate(() => undefined, 100),
  answerReply: () => simulate<{ id: string; status: string }>(() => { throw rule('BR-EML-03', 'Demo mode: there are no client replies to answer.'); }, 200),
  checkReplies: (_opts?: { minSeconds?: number }) => simulate(() => ({ saved: 0, error: null, mailbox: { configured: false } }), 300),
  conversations: (clientId: string) =>
    simulate(() => {
      const mine = getState().drafts.filter((d) => d.clientId === clientId && d.status !== 'cancelled' && d.status !== 'rejected');
      return mine
        .map((d) => {
          const at = d.sentAt ?? d.scheduledFor ?? d.createdAt;
          const items: ConversationItem[] = [{ id: `out-${d.id}`, direction: 'out', emailId: d.id, subject: d.subject, body: d.body ?? '', at, status: d.status, scheduledFor: d.scheduledFor }];
          // Demo mode: a sample answer under sent emails, so the conversation view can be tried.
          if (d.status === 'sent' && d.sentAt) {
            const replyAt = new Date(Date.parse(d.sentAt) + 45 * 60_000).toISOString();
            items.push({ id: `in-demo-${d.id}`, direction: 'in', subject: `Re: ${d.subject}`, body: 'Thank you po! Noted, I will settle it this week.', fullBody: `Thank you po! Noted, I will settle it this week.\n\nOn ${new Date(d.sentAt).toDateString()} you wrote:\n> ${(d.body ?? '').split('\n')[0]}`, at: replyAt, read: true, fromName: clientName(d.clientId) });
          }
          return { key: `email:${d.id}`, subject: d.subject, lastAt: items[items.length - 1].at, unread: 0, items };
        })
        .sort((a, b) => b.lastAt.localeCompare(a.lastAt));
    }, 200),
  markConversationsRead: () => simulate(() => undefined, 100),

  // Demo mode: the sample answers under sent emails also fill the Messages page, so it can be tried.
  messages: (params) =>
    simulate(() => {
      const search = (params?.q ?? '').trim().toLowerCase();
      const rows = demoThreads()
        .filter((t) => params?.status !== 'unread' || t.unread > 0)
        .map((t) => {
          const last = t.items[t.items.length - 1];
          return { key: t.key, clientId: t.client.id, clientName: t.client.name, clientEmail: t.client.email, subject: t.subject, lastAt: t.lastAt, unread: t.unread, preview: last.body.replace(/\s+/g, ' ').slice(0, 140), lastFrom: last.direction === 'out' ? ('you' as const) : ('client' as const) };
        })
        .filter((r) => !search || `${r.clientName} ${r.clientEmail ?? ''} ${r.subject} ${r.preview}`.toLowerCase().includes(search));
      return { rows, unread: 0, mailbox: { configured: false } };
    }, 200),
  messageThread: (key) =>
    simulate(() => {
      const t = demoThreads().find((x) => x.key === key);
      if (!t) throw notFound('Conversation');
      return t;
    }, 200),
  markThreadRead: () => simulate(() => undefined, 100),
  // Demo mode: no mailbox, so there are no attachment files to open or save.
  attachmentUrl: () => undefined,
  saveAttachment: () => simulate<ClientDocument>(() => { throw rule('BR-EML-04', 'Demo mode: there is no mailbox to read the file from.'); }, 200),
};

function demoThreads(): MessageThread[] {
  const s = getState();
  return s.drafts
    .filter((d) => d.status === 'sent' && d.sentAt)
    .map((d) => {
      const c = s.clients.find((x) => x.id === d.clientId);
      const name = clientName(d.clientId);
      const replyAt = new Date(Date.parse(d.sentAt!) + 45 * 60_000).toISOString();
      const items: ConversationItem[] = [
        { id: `out-${d.id}`, direction: 'out', emailId: d.id, subject: d.subject, body: d.body ?? '', at: d.sentAt!, status: d.status },
        { id: `in-demo-${d.id}`, direction: 'in', replyId: `demo-${d.id}`, subject: `Re: ${d.subject}`, body: 'Thank you po! Noted, I will settle it this week.', at: replyAt, read: true, fromName: name },
      ];
      return { key: `email:${d.id}`, subject: d.subject, lastAt: replyAt, unread: 0, replyToId: `demo-${d.id}`, items, client: { id: d.clientId, name, firstName: c?.firstName, email: c?.email } };
    })
    .sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}
