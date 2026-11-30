// In-memory "server" for Stage A. One mutable state object shared by every mock adapter, so an action in one
// module (e.g. Quick Add → new client) is visible everywhere. Reset on page reload; `resetStore()` is used by tests.
import { buildSeed, type SeedData } from '@/data/mock/seed';
import type { Activity, ActivityType, Notification } from '@/types';
import { hoursAgo, uid } from '@/lib/utils';
import { daysFromToday, nextOccurrence, todayManila } from '@/lib/manila';
import { daysOverdue, isOverdue } from '@/lib/premiums';
import { formatPeso } from '@/lib/money';
import { balanceCents } from '@/lib/premiums';
import { clientIndex, fullName, policyIndex, tasksDueCount } from './selectors';

export interface MockState extends SeedData {
  notifications: Notification[];
  automationPaused: boolean;
}

function buildNotifications(data: SeedData): Notification[] {
  const today = todayManila();
  const clients = clientIndex(data);
  const policies = policyIndex(data);
  const out: Notification[] = [];

  const worst = data.installments.filter(isOverdue).sort((a, b) => daysOverdue(b) - daysOverdue(a))[0];
  if (worst) {
    const p = policies.get(worst.policyId)!;
    out.push({
      id: 'n_overdue',
      kind: 'lapse',
      title: 'Premium overdue',
      description: `${fullName(clients.get(worst.ownerId)!)} — ${p.policyNumber} is ${daysOverdue(worst)} days past due (${formatPeso(balanceCents(worst))}).`,
      timestamp: hoursAgo(1),
      read: false,
      href: '/lapses',
    });
  }

  const nextBirthday = data.clients
    .filter((c) => c.status !== 'inactive' && !c.archivedAt && !!c.birthDate)
    .map((c) => ({ c, occ: nextOccurrence(c.birthDate, today) }))
    .sort((a, b) => a.occ.date.localeCompare(b.occ.date))[0];
  if (nextBirthday) {
    const n = daysFromToday(nextBirthday.occ.date);
    out.push({
      id: 'n_birthday',
      kind: 'birthday',
      title: n === 0 ? 'Birthday today' : n === 1 ? 'Birthday tomorrow' : `Birthday in ${n} days`,
      description: `${fullName(nextBirthday.c)} turns ${nextBirthday.occ.count}. Prepare a greeting for your approval.`,
      timestamp: hoursAgo(3),
      read: false,
      href: '/birthdays',
    });
  }

  const overdueTasks = data.tasks.filter((t) => t.status === 'Pending' && t.dueDate < today).length;
  if (overdueTasks) out.push({ id: 'n_tasks', kind: 'task', title: `${overdueTasks} overdue ${overdueTasks === 1 ? 'task' : 'tasks'}`, description: 'Review your overdue follow-ups.', timestamp: hoursAgo(5), read: false, href: '/tasks' });

  const unverified = data.installments.filter((i) => i.payments.some((p) => !p.verified)).length;
  if (unverified) out.push({ id: 'n_verify', kind: 'payment', title: `${unverified} ${unverified === 1 ? 'payment needs' : 'payments need'} verification`, description: 'Check receipts and confirm the payments.', timestamp: hoursAgo(7), read: true, href: '/payments' });

  return out;
}

function init(): MockState {
  const data = buildSeed();
  return { ...data, notifications: buildNotifications(data), automationPaused: false };
}

let state: MockState = init();

export const getState = (): MockState => state;
export const resetStore = () => {
  state = init();
};

export function pushActivity(type: ActivityType, message: string, clientId?: string): Activity {
  const a: Activity = { id: uid('act'), type, message, clientId, timestamp: new Date().toISOString() };
  state.activities = [a, ...state.activities].slice(0, 50);
  return a;
}

/** Appends to the Settings → Activity log (newest first). */
export function pushAudit(action: string, target: string) {
  state.audit = [{ id: uid('au'), at: new Date().toISOString(), action, target }, ...state.audit].slice(0, 200);
}

export const pendingApprovalCount = () => state.drafts.filter((d) => d.status === 'pending_approval').length;
export { tasksDueCount };
