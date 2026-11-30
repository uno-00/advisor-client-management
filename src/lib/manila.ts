// Business-date helpers. Business dates are `YYYY-MM-DD` strings in Asia/Manila (ADR-05).
// We never call `new Date('YYYY-MM-DD')` (parsed as UTC) — all arithmetic goes through UTC-midnight day numbers.

export const MANILA_TZ = 'Asia/Manila';

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const manilaParts = new Intl.DateTimeFormat('en-CA', { timeZone: MANILA_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Overridable clock so tests (and Feb 29 / midnight cases) can freeze time. */
let nowProvider: () => Date = () => new Date();
export function setClock(provider: (() => Date) | null) {
  nowProvider = provider ?? (() => new Date());
}

export function isValidISODate(iso: string): boolean {
  const m = ISO_RE.exec(iso);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** Today's calendar date in Manila, regardless of the browser's timezone. */
export function todayManila(): string {
  return manilaParts.format(nowProvider());
}

function toDayNumber(iso: string): number {
  const m = ISO_RE.exec(iso);
  if (!m) throw new Error(`Invalid ISO date: ${iso}`);
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000);
}

function fromDayNumber(n: number): string {
  const d = new Date(n * 86_400_000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function addDays(iso: string, days: number): string {
  return fromDayNumber(toDayNumber(iso) + days);
}

/** Whole days from `a` to `b` (positive when b is later). */
export function diffDays(a: string, b: string): number {
  return toDayNumber(b) - toDayNumber(a);
}

export function daysFromToday(iso: string): number {
  return diffDays(todayManila(), iso);
}

export function dayOffset(offset: number): string {
  return addDays(todayManila(), offset);
}

export function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** Month-day helper `MM-DD` used for birthday/anniversary indexing. */
export function monthDay(iso: string): string {
  return iso.slice(5);
}

/**
 * Next observed occurrence of an annual date (birthday / policy anniversary) on or after `from`.
 * Feb 29 is observed on Feb 28 in non-leap years (BR-BDA-03).
 */
export function nextOccurrence(sourceIso: string, from: string = todayManila()): { date: string; year: number; count: number } {
  const [sy, sm, sd] = sourceIso.split('-').map(Number);
  const fromYear = Number(from.slice(0, 4));
  for (let year = fromYear; year <= fromYear + 1; year++) {
    const day = sm === 2 && sd === 29 && !isLeapYear(year) ? 28 : sd;
    const date = `${year}-${String(sm).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (date >= from) return { date, year, count: year - sy };
  }
  // Unreachable: a date within the next year always exists.
  throw new Error('nextOccurrence failed');
}

export function ageOn(birthIso: string, on: string = todayManila()): number {
  const [by, bm, bd] = birthIso.split('-').map(Number);
  const [y, m, d] = on.split('-').map(Number);
  let age = y - by;
  if (m < bm || (m === bm && d < bd)) age--;
  return age;
}

export function formatManilaDate(iso: string, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-PH', { ...opts, timeZone: 'UTC' });
}

export function relativeDayLabel(iso: string): string {
  const n = daysFromToday(iso);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  if (n < 0) return `${Math.abs(n)} days overdue`;
  return `In ${n} days`;
}

/** Adds calendar months, clamping the day to the target month's length (Jan 31 + 1 month → Feb 28/29). */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const lastDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, lastDay)).padStart(2, '0')}`;
}

/** `YYYY-MM` of a date. */
export const monthKey = (iso: string) => iso.slice(0, 7);

export function startOfMonth(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

export function endOfMonth(iso: string): string {
  return addDays(addMonths(startOfMonth(iso), 1), -1);
}

/** `Nov` style label for a `YYYY-MM` key. */
export function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-PH', { month: 'short', timeZone: 'UTC' });
}
