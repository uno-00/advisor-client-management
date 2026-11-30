// Mock Sales APIs: New Business (applications) and the Pipeline (opportunities).
import type { NewBusinessApi, PipelineApi } from '@/services/contracts';
import type { NewBusinessRow, OpportunityRow } from '@/types/modules';
import type { NewBusinessStage } from '@/types/modules';
import { diffDays, todayManila } from '@/lib/manila';
import { formatPeso } from '@/lib/money';
import { uid } from '@/lib/utils';
import { NB_REQUIREMENT_DEFS, allNeededReceived, neededRequirements } from '@/lib/newBusiness';
import { simulate } from './db';
import { clientById, clientName, invalid, notFound, rule } from './common';
import { getState, pushActivity } from './store';

const FORWARD: NewBusinessStage[] = ['submitted', 'requirements', 'underwriting', 'approved', 'issued'];
const MIN_APE = 1_000_00;
const MAX_APE = 1_000_000_000_00;

/* ------------------------------ New Business ------------------------------ */
function toRow(n: ReturnType<typeof getState>['newBusiness'][number]): NewBusinessRow {
  const c = clientById(n.clientId);
  const closed = n.stage === 'issued' || n.stage === 'declined';
  return { ...n, clientName: clientName(n.clientId), clientStatus: c?.status ?? 'active', receivedCount: neededRequirements(n.requirements).filter((r) => r.received).length, neededCount: neededRequirements(n.requirements).length, daysOpen: closed ? 0 : Math.max(0, diffDays(todayManila(), n.submittedDate)) };
}

function findCase(id: string) {
  const n = getState().newBusiness.find((x) => x.id === id);
  if (!n) throw notFound('Application');
  return n;
}

export const mockNewBusiness: NewBusinessApi = {
  list: (params = {}) =>
    simulate(() => {
      const q = params.q?.trim().toLowerCase();
      const order: Record<NewBusinessStage, number> = { requirements: 0, submitted: 1, underwriting: 2, approved: 3, issued: 4, declined: 5 };
      return getState()
        .newBusiness.map(toRow)
        .filter((n) => !params.stage || params.stage === 'all' || n.stage === params.stage)
        .filter((n) => !q || `${n.clientName} ${n.productName}`.toLowerCase().includes(q))
        .sort((a, b) => order[a.stage] - order[b.stage] || b.submittedDate.localeCompare(a.submittedDate));
    }, 300),

  create: (input) =>
    simulate(() => {
      const e: Record<string, string[]> = {};
      const c = clientById(input.clientId);
      if (!c || c.archivedAt) e.clientId = ['Choose a client or prospect.'];
      else if (c.status === 'inactive') e.clientId = ['This client is inactive.'];
      const product = input.productName.trim();
      if (product.length < 2 || product.length > 80) e.productName = ['Enter the product name (2–80 characters).'];
      if (!Number.isInteger(input.apeCents) || input.apeCents < MIN_APE) e.apeCents = ['Annual premium must be at least ₱1,000.'];
      else if (input.apeCents > MAX_APE) e.apeCents = ['Annual premium looks too large.'];
      if ((input.notes ?? '').length > 500) e.notes = ['Notes are limited to 500 characters.'];
      if (Object.keys(e).length) throw invalid(e);
      const nb = {
        id: uid('nb'),
        clientId: input.clientId,
        productName: product,
        productType: input.productType,
        apeCents: input.apeCents,
        stage: 'submitted' as const,
        submittedDate: todayManila(),
        requirements: NB_REQUIREMENT_DEFS.map((d) => ({ id: uid('nbr'), key: d.key, label: d.label, required: d.conditional ? !!input.medicalExamRequired : true, received: false })),
        notes: input.notes?.trim() || undefined,
      };
      getState().newBusiness.unshift(nb);
      pushActivity('pipeline', `Application started for ${clientName(input.clientId)}: ${product} (${formatPeso(input.apeCents)}/yr)`, input.clientId);
      return { id: nb.id };
    }, 350),

  setStage: (id, stage) =>
    simulate(() => {
      const n = findCase(id);
      if (n.stage === stage) return;
      if (n.stage === 'issued') throw rule('BR-NB-01', 'An issued application is closed.');
      if (stage === 'declined') {
        n.stage = 'declined';
      } else if (n.stage === 'declined') {
        if (stage !== 'submitted') throw rule('BR-NB-01', 'A declined application can only be reopened as Submitted.');
        n.stage = 'submitted';
      } else {
        if (FORWARD.indexOf(stage) < FORWARD.indexOf(n.stage)) throw rule('BR-NB-01', 'Applications only move forward. Decline it and restart if needed.');
        if (stage === 'approved' && !allNeededReceived(n.requirements)) throw rule('BR-NB-02', 'Every needed requirement must be received before approval.');
        if (stage === 'issued' && n.stage !== 'approved') throw rule('BR-NB-03', 'Only an approved application can be marked issued.');
        n.stage = stage;
      }
      pushActivity('pipeline', `Application for ${clientName(n.clientId)} is now ${stage.replace('_', ' ')}`, n.clientId);
    }, 300),

  toggleRequirement: (id, requirementId) =>
    simulate(() => {
      const n = findCase(id);
      if (n.stage === 'issued' || n.stage === 'declined') throw rule('BR-NB-01', 'This application is closed.');
      const r = n.requirements.find((x) => x.id === requirementId);
      if (!r) throw notFound('Requirement');
      if (!r.required) throw rule('BR-NB-04', `${r.label} is not needed for this client. Turn on "Needs a medical exam" first.`);
      r.received = !r.received;
    }, 150),

  setMedicalRequired: (id, required) =>
    simulate(() => {
      const n = findCase(id);
      if (n.stage === 'issued' || n.stage === 'declined') throw rule('BR-NB-01', 'This application is closed.');
      const medical = n.requirements.find((r) => r.key === 'medical');
      if (!medical) throw notFound('Requirement');
      medical.required = required;
      if (!required) medical.received = false; // healthy client: nothing to collect
      pushActivity('pipeline', `Medical exam ${required ? 'required' : 'not needed'} for ${clientName(n.clientId)}'s application`, n.clientId);
    }, 200),
};

/* ------------------------------ Pipeline ------------------------------ */
const PROBABILITY = { lead: 10, initial_contact: 20, needs_analysis: 35, presentation: 50, follow_up: 60, application: 80, closed_won: 100, closed_lost: 0 } as const;

const toOpp = (o: ReturnType<typeof getState>['opportunities'][number]): OpportunityRow => ({ ...o, clientName: clientName(o.clientId) });

export const mockPipeline: PipelineApi = {
  list: () => simulate(() => getState().opportunities.map(toOpp), 300),

  create: (input) =>
    simulate(() => {
      const e: Record<string, string[]> = {};
      const c = clientById(input.clientId);
      if (!c || c.archivedAt) e.clientId = ['Choose a client or prospect.'];
      const title = input.title.trim();
      if (title.length < 3 || title.length > 120) e.title = ['Enter a title (3–120 characters).'];
      if (!Number.isInteger(input.expectedPremiumCents) || input.expectedPremiumCents < MIN_APE) e.expectedPremiumCents = ['Expected premium must be at least ₱1,000.'];
      else if (input.expectedPremiumCents > MAX_APE) e.expectedPremiumCents = ['Expected premium looks too large.'];
      if (input.stage === 'closed_lost') e.stage = ['Start the opportunity open, then close it as lost with a reason.'];
      if (Object.keys(e).length) throw invalid(e);
      const opp = { id: uid('o'), clientId: input.clientId, title, stage: input.stage, expectedPremiumCents: input.expectedPremiumCents, probability: PROBABILITY[input.stage], updatedAt: todayManila() };
      getState().opportunities.unshift(opp);
      pushActivity('pipeline', `New opportunity: ${title}`, input.clientId);
      return { id: opp.id };
    }, 300),

  move: (id, stage, reason) =>
    simulate(() => {
      const o = getState().opportunities.find((x) => x.id === id);
      if (!o) throw notFound('Opportunity');
      if (o.stage === stage) return;
      if (stage === 'closed_lost' && (reason ?? '').trim().length < 3) throw invalid({ reason: ['Say why it was lost (at least 3 characters).'] });
      o.stage = stage;
      o.probability = PROBABILITY[stage];
      o.updatedAt = todayManila();
      o.lostReason = stage === 'closed_lost' ? reason!.trim() : undefined;
      pushActivity('pipeline', `${clientName(o.clientId)} moved to ${stage.replace(/_/g, ' ')}`, o.clientId);
    }, 250),

  remove: (id) =>
    simulate(() => {
      if (!getState().opportunities.some((o) => o.id === id)) throw notFound('Opportunity');
      const s = getState();
      s.opportunities = s.opportunities.filter((o) => o.id !== id);
    }, 200),
};
