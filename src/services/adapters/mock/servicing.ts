// Mock Servicing API: After Sales (Policy Delivery is one of its types). Same rules as the Laravel ServicingService.
import type { AfterSalesApi } from '@/services/contracts';
import type { AfterSalesRecord, AfterSalesRow, AfterSalesStage, AfterSalesType } from '@/types/modules';
import type { Policy } from '@/types/domain';
import { todayManila } from '@/lib/manila';
import { isActivePolicy } from '@/lib/policyRules';
import { uid } from '@/lib/utils';
import { simulate } from './db';
import { clientById, clientName, invalid, notFound, policyById } from './common';
import { getState, pushActivity } from './store';

export const AFTER_SALES_TYPES: AfterSalesType[] = ['welcome_call', 'thank_you', 'check_in', 'policy_delivery', 'customer_info_update', 'claim_assistance'];
export const AFTER_SALES_STAGES: AfterSalesStage[] = ['initial_email', 'outstanding_requirement', 'pending', 'completed'];

const now = () => new Date().toISOString();

/**
 * Policy Delivery: a follow-up is opened for every policy once it is in force (stage "Initial Email"), unless it already
 * has one. `delivered`: delivered long ago (Import PDF), so it starts as completed.
 */
export function ensureDelivery(p: Policy, delivered = false) {
  const s = getState();
  if (!isActivePolicy(p.status) || s.afterSales.some((a) => a.policyId === p.id && a.type === 'policy_delivery')) return;
  s.afterSales.unshift({
    id: uid('as'),
    clientId: p.ownerId,
    policyId: p.id,
    type: 'policy_delivery',
    stage: delivered ? 'completed' : 'initial_email',
    completedDate: delivered ? todayManila() : undefined,
    notes: delivered ? 'Already delivered (imported from the Policy Information Report).' : undefined,
    createdAt: now(),
    updatedAt: now(),
  });
}

/** Import PDF "already delivered": completes the delivery follow-up while it is still at its first stage. */
export function markDeliveredOnImport(p: Policy) {
  const open = getState().afterSales.filter((a) => a.policyId === p.id && a.type === 'policy_delivery' && a.stage === 'initial_email');
  if (!open.length) return ensureDelivery(p, true);
  open.forEach((a) => {
    a.stage = 'completed';
    a.completedDate = todayManila();
    a.notes ??= 'Already delivered (imported from the Policy Information Report).';
    a.updatedAt = now();
  });
}

function toAfterRow(a: AfterSalesRecord): AfterSalesRow {
  const p = a.policyId ? policyById(a.policyId) : undefined;
  return { ...a, clientName: clientName(a.clientId), policyNumber: p?.policyNumber, productName: p?.productName };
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
      const stage = params.stage ?? 'all';
      const order = (x: AfterSalesStage) => AFTER_SALES_STAGES.indexOf(x);
      return getState()
        .afterSales.map(toAfterRow)
        .filter((a) => stage === 'all' || (stage === 'open' ? a.stage !== 'completed' : a.stage === stage))
        .filter((a) => !q || `${a.clientName} ${a.policyNumber ?? ''} ${a.notes ?? ''}`.toLowerCase().includes(q))
        .sort((a, b) => {
          const ca = a.stage === 'completed';
          const cb = b.stage === 'completed';
          if (ca !== cb) return Number(ca) - Number(cb);
          return ca ? (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') : order(a.stage) - order(b.stage) || (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
        });
    }, 300),

  create: (input) =>
    simulate(() => {
      const s = getState();
      const e: Record<string, string[]> = {};
      const client = clientById(input.clientId);
      if (!client || client.archivedAt) e.clientId = ['Choose the policy insured.'];
      if (input.policyId) {
        const p = policyById(input.policyId);
        if (!p || p.ownerId !== input.clientId) e.policyId = ['That policy does not belong to this client.'];
      }
      if (!AFTER_SALES_TYPES.includes(input.type)) e.type = ['Choose a type.'];
      if (!AFTER_SALES_STAGES.includes(input.stage)) e.stage = ['Choose a status stage.'];
      if ((input.notes ?? '').length > 500) e.notes = ['Notes are limited to 500 characters.'];
      if (Object.keys(e).length) throw invalid(e);
      const rec: AfterSalesRecord = {
        id: uid('as'),
        clientId: input.clientId,
        policyId: input.policyId || undefined,
        type: input.type,
        stage: input.stage,
        completedDate: input.stage === 'completed' ? todayManila() : undefined,
        notes: input.notes?.trim() || undefined,
        createdAt: now(),
        updatedAt: now(),
      };
      s.afterSales.unshift(rec);
      pushActivity('client', `After-sales follow-up added for ${clientName(input.clientId)}`, input.clientId);
      return { id: rec.id };
    }, 300),

  setStage: (id, { stage, notes }) =>
    simulate(() => {
      const a = findAfter(id);
      const e: Record<string, string[]> = {};
      if (!AFTER_SALES_STAGES.includes(stage)) e.stage = ['Choose a status stage.'];
      if ((notes ?? '').length > 500) e.notes = ['Notes are limited to 500 characters.'];
      if (Object.keys(e).length) throw invalid(e);
      const wasDone = a.stage === 'completed';
      a.stage = stage;
      a.completedDate = stage === 'completed' ? (a.completedDate ?? todayManila()) : undefined;
      if (notes !== undefined) a.notes = notes.trim() || undefined;
      a.updatedAt = now();
      if (stage === 'completed' && !wasDone) {
        const c = clientById(a.clientId);
        if (c) c.lastContactedAt = todayManila();
      }
    }, 250),

  remove: (id) =>
    simulate(() => {
      findAfter(id);
      const s = getState();
      s.afterSales = s.afterSales.filter((a) => a.id !== id);
    }, 200),
};
