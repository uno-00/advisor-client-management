// Policy business rules (BR-POL). Pure, so the mock API now and the Laravel service later express the same thing.
import type { PolicyStatus } from '@/types/domain';

/** BR-POL-03: the only allowed status transitions. */
export const ALLOWED_TRANSITIONS: Record<PolicyStatus, PolicyStatus[]> = {
  pending: ['in_force', 'declined', 'cancelled'],
  in_force: ['lapsed', 'surrendered', 'matured', 'cancelled'],
  reinstated: ['lapsed', 'surrendered', 'matured', 'cancelled'],
  lapsed: ['reinstated', 'cancelled'],
  surrendered: [],
  matured: [],
  cancelled: [],
  declined: [],
};

/** Transitions that need a written reason (BR-POL-03). */
export const REASON_REQUIRED: PolicyStatus[] = ['lapsed', 'surrendered', 'cancelled'];

/** In Force or Reinstated: counted in client totals, anniversaries and premium tracking (BR-POL-04, BR-POL-06). */
export const isActivePolicy = (s: PolicyStatus) => s === 'in_force' || s === 'reinstated';

/** Closed policies can no longer be edited. */
export const isTerminalPolicy = (s: PolicyStatus) => ALLOWED_TRANSITIONS[s].length === 0;

export const canTransition = (from: PolicyStatus, to: PolicyStatus) => ALLOWED_TRANSITIONS[from].includes(to);

export const POLICY_NUMBER_RE = /^[A-Z0-9][A-Z0-9-]{3,19}$/;
export const normalizePolicyNumber = (s: string) => s.trim().toUpperCase();
