import type { QueryClient } from '@tanstack/react-query';

/**
 * After any write, refresh everything derived from CRM data (lists, details, KPIs, badges, reports).
 * Deliberately coarse in Stage A: the mock "server" is in memory, so refetching is cheap and always correct.
 * The signed-in session is left alone.
 */
export function invalidateCrmData(qc: QueryClient) {
  return qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
}
