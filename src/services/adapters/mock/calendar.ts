// Demo mode: the Calendar from the in-memory data, with the same rules as the server (CalendarService).
import type { CalendarApi } from '@/services/contracts';
import type { CalendarEvent } from '@/types/modules';
import { daysFromToday, diffDays, isValidISODate, todayManila } from '@/lib/manila';
import { formatPeso } from '@/lib/money';
import { balanceCents, isOverdue } from '@/lib/premiums';
import { isActivePolicy } from '@/lib/policyRules';
import { invalid } from './common';
import { simulate } from './db';
import { clientIndex, fullName, policyIndex } from './selectors';
import { getState } from './store';

const AFTER_SALES: Record<string, string> = {
  welcome_call: 'Welcome call', thank_you: 'Thank-you note', check_in: 'Check-in',
  service_request: 'Service request', customer_info_update: 'Customer info update', claim_assistance: 'Claim assistance',
};

const ordinal = (n: number) => ([11, 12, 13].includes(n % 100) ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'));

/** The same month/day in another year (29 Feb → 28 Feb when that year has none). */
function onYear(source: string, year: number): string {
  const md = source.slice(5);
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return `${year}-${md === '02-29' && !leap ? '02-28' : md}`;
}

export const mockCalendar: CalendarApi = {
  events: ({ from, to }) =>
    simulate(() => {
      if (!isValidISODate(from) || !isValidISODate(to) || to < from) throw invalid({ from: ['Choose a valid date range.'] });
      if (diffDays(from, to) > 62) throw invalid({ to: ['Show at most 62 days at a time.'] });
      const s = getState();
      const today = todayManila();
      const clients = clientIndex(s);
      const policies = policyIndex(s);
      const inRange = (iso?: string) => !!iso && iso >= from && iso <= to;
      const years = Array.from({ length: Number(to.slice(0, 4)) - Number(from.slice(0, 4)) + 1 }, (_, i) => Number(from.slice(0, 4)) + i);
      const out: CalendarEvent[] = [];

      for (const a of s.appointments) {
        if (!inRange(a.date)) continue;
        const c = s.clients.find((x) => fullName(x).toLowerCase() === a.clientName.trim().toLowerCase());
        out.push({ id: `appt-${a.id}`, kind: 'appointment', date: a.date, title: a.title, detail: a.detail ? `${a.type} · ${a.detail}` : a.type, clientName: a.clientName || undefined, clientId: c?.id, appointmentId: a.id, appointmentType: a.type, notes: a.detail, href: c ? `/clients/${c.id}` : `/calendar?day=${a.date}`, done: a.completed || undefined, overdue: (!a.completed && a.date < today) || undefined });
      }
      for (const t of s.tasks) {
        if (!inRange(t.dueDate)) continue;
        const done = t.status === 'Completed';
        const tab = done ? 'completed' : t.dueDate < today ? 'overdue' : t.dueDate === today ? 'today' : 'upcoming';
        out.push({ id: `task-${t.id}`, kind: 'task', date: t.dueDate, time: t.dueTime, title: t.title, detail: `${t.category} · ${t.priority} priority`, clientName: t.clientName, clientId: t.clientId, href: `/tasks?${new URLSearchParams({ tab, q: t.title })}`, done: done || undefined, overdue: (!done && t.dueDate < today) || undefined });
      }
      for (const i of s.installments) {
        const p = policies.get(i.policyId);
        if (!p || !isActivePolicy(p.status) || !inRange(i.dueDate) || i.waived || balanceCents(i) <= 0) continue;
        out.push({ id: `prem-${i.id}`, kind: 'premium', date: i.dueDate, title: `Premium due · ${p.policyNumber}`, detail: `${formatPeso(balanceCents(i))} · ${p.productName}`, clientName: clients.get(p.ownerId) ? fullName(clients.get(p.ownerId)!) : undefined, href: '/payments', overdue: isOverdue(i) || undefined });
      }
      for (const c of s.clients) {
        if (c.archivedAt || c.status === 'inactive' || !c.birthDate) continue;
        for (const y of years) {
          const iso = onYear(c.birthDate, y);
          if (inRange(iso)) out.push({ id: `bday-${c.id}-${y}`, kind: 'birthday', date: iso, title: `${fullName(c)} turns ${y - Number(c.birthDate.slice(0, 4))}`, clientName: fullName(c), href: `/clients/${c.id}` });
        }
      }
      for (const p of s.policies) {
        const c = clients.get(p.ownerId);
        if (!isActivePolicy(p.status) || !c || !p.issueDate) continue;
        for (const y of years) {
          const n = y - Number(p.issueDate.slice(0, 4));
          const iso = onYear(p.issueDate, y);
          if (n >= 1 && inRange(iso)) out.push({ id: `anniv-${p.id}-${y}`, kind: 'anniversary', date: iso, title: `${n}${ordinal(n)} policy anniversary`, detail: `${p.productName} · ${p.policyNumber}`, clientName: fullName(c), href: `/policies/${p.id}` });
        }
      }
      for (const r of s.reviews) {
        if (r.status !== 'to_schedule' && r.status !== 'scheduled') continue;
        const scheduled = r.status === 'scheduled' && !!r.scheduledDate;
        const iso = scheduled ? r.scheduledDate! : r.dueDate;
        const p = policies.get(r.policyId);
        if (!p || !inRange(iso)) continue;
        out.push({ id: `review-${r.id}`, kind: 'review', date: iso, title: `${scheduled ? 'Policy review' : 'Policy review due'} · ${p.policyNumber}`, detail: scheduled ? 'Scheduled' : 'Not scheduled yet', clientName: clients.get(p.ownerId) ? fullName(clients.get(p.ownerId)!) : undefined, href: '/policy-review', overdue: (!scheduled && iso < today) || undefined });
      }
      for (const d of s.deliveries) {
        const p = policies.get(d.policyId);
        if (d.status !== 'scheduled' || !p || !inRange(d.scheduledDate)) continue;
        out.push({ id: `delivery-${d.id}`, kind: 'delivery', date: d.scheduledDate!, title: `Policy delivery · ${p.policyNumber}`, detail: p.productName, clientName: clients.get(p.ownerId) ? fullName(clients.get(p.ownerId)!) : undefined, href: '/policy-delivery' });
      }
      for (const a of s.afterSales) {
        if (a.status !== 'open' || !inRange(a.dueDate)) continue;
        const c = clients.get(a.clientId);
        out.push({ id: `after-${a.id}`, kind: 'after_sales', date: a.dueDate, title: AFTER_SALES[a.type] ?? 'After-sales follow-up', detail: a.notes, clientName: c ? fullName(c) : undefined, href: '/after-sales', overdue: daysFromToday(a.dueDate) < 0 || undefined });
      }

      return out.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '99').localeCompare(b.time ?? '99') || a.title.localeCompare(b.title));
    }, 200),
};
