// New Business requirement checklist (advisor-confirmed 2026-11-28):
//  - Proof of income is NOT collected.
//  - Medical exam results are only needed when the client is not healthy or the insurer asks for them.
//    For a healthy client the item is "Not needed" and does not block approval.
import type { NewBusinessRequirement, RequirementKey } from '@/types/modules';

export interface RequirementDef {
  key: RequirementKey;
  label: string;
  /** Needed only for some clients (switched on per application). */
  conditional: boolean;
}

export const NB_REQUIREMENT_DEFS: readonly RequirementDef[] = [
  { key: 'application', label: 'Signed application', conditional: false },
  { key: 'valid_id', label: 'Valid ID', conditional: false },
  { key: 'medical', label: 'Medical exam results', conditional: true },
  { key: 'initial_premium', label: 'Initial premium paid', conditional: false },
];

export const neededRequirements = (reqs: NewBusinessRequirement[]) => reqs.filter((r) => r.required);
export const allNeededReceived = (reqs: NewBusinessRequirement[]) => neededRequirements(reqs).every((r) => r.received);
