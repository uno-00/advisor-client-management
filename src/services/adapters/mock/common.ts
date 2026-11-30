// Small helpers shared by the mock adapters.
import { ApiError } from '@/services/http/errors';
import type { Client, Policy } from '@/types/domain';
import { fullName } from './selectors';
import { getState } from './store';

export const invalid = (errors: Record<string, string[]>) => new ApiError({ status: 422, code: 'validation_failed', message: 'The given data was invalid.', errors });
export const notFound = (what: string) => new ApiError({ status: 404, code: 'not_found', message: `${what} was not found.` });
export const rule = (ruleId: string, message: string) => new ApiError({ status: 409, code: 'rule_violation', rule: ruleId, message });

export const clientById = (id: string): Client | undefined => getState().clients.find((c) => c.id === id);
export const policyById = (id: string): Policy | undefined => getState().policies.find((p) => p.id === id);
export const clientName = (id: string) => {
  const c = clientById(id);
  return c ? fullName(c) : 'Unknown client';
};
export const paginate = <T,>(rows: T[], page = 1, perPage = 25) => {
  const size = Math.min(100, Math.max(1, perPage));
  const lastPage = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(1, page), lastPage);
  return { data: rows.slice((p - 1) * size, p * size), meta: { page: p, perPage: size, total: rows.length, lastPage } };
};
