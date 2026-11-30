// "Client since" years. Existing clients can be recorded back to 2015 (advisor's earliest clients).
import { todayManila } from './manila';

export const FIRST_CLIENT_YEAR = 2015;

/** Newest first: [current year, …, 2015]. */
export function clientSinceYears(today = todayManila()): number[] {
  const current = Number(today.slice(0, 4));
  return Array.from({ length: current - FIRST_CLIENT_YEAR + 1 }, (_, i) => current - i);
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
