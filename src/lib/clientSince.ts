// "Client since" (issue year: the year the client's first policy was issued). Existing clients can be recorded back to
// 2015 (the advisor's earliest clients). Orphaned clients (inherited from an advisor who left) can go back further, and a
// year the system already saved (from a policy's issue date) is always accepted, so an edit never gets stuck on it.
import { todayManila } from './manila';

export const FIRST_CLIENT_YEAR = 2015;
/** Orphaned clients' policies can predate the advisor. */
export const ORPHANED_FIRST_YEAR = 1980;

/** The earliest issue year allowed for this client (same rule as the server). */
export function firstIssueYear(status: string, savedSince?: string): number {
  const saved = savedSince ? Number(savedSince.slice(0, 4)) : NaN;
  const base = status === 'orphaned' ? ORPHANED_FIRST_YEAR : FIRST_CLIENT_YEAR;
  return Number.isInteger(saved) && saved > 0 ? Math.min(base, saved) : base;
}

/** Newest first: [current year, …, earliest]. */
export function clientSinceYears(today = todayManila(), earliest = FIRST_CLIENT_YEAR): number[] {
  const current = Number(today.slice(0, 4));
  return Array.from({ length: Math.max(1, current - earliest + 1) }, (_, i) => current - i);
}

/**
 * Turns the chosen year into a date. Keeps the exact date when the year didn't change; uses today for the
 * current year (a brand-new client); otherwise January 1 of that year (only the year is known).
 */
export function clientSinceFromYear(year: number, existing?: string, today = todayManila()): string {
  if (existing && Number(existing.slice(0, 4)) === year) return existing;
  if (year === Number(today.slice(0, 4))) return today;
  return `${year}-01-01`;
}
