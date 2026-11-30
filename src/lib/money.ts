// Money is stored and transmitted as integer centavos (ADR-05). The UI edits pesos as strings.
// No floating-point arithmetic is ever performed on money values.

const MONEY_RE = /^-?\d+(\.\d{1,2})?$/;

/** "₱12,500.50" | "12500.5" | 12500.5 → 1250050. Returns null when the input is not a valid amount. */
export function pesosToCents(input: string | number): number | null {
  const raw = typeof input === 'number' ? String(input) : input;
  const cleaned = raw.replace(/[₱,\s]/g, '').replace(/^PHP/i, '');
  if (!MONEY_RE.test(cleaned)) return null;
  const negative = cleaned.startsWith('-');
  const [whole, frac = ''] = cleaned.replace('-', '').split('.');
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? (negative ? -cents : cents) : null;
}

/** 1250050 → "12500.50" (editable plain string, no grouping). */
export function centsToPesos(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pesoWhole = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 });
const pesoCompact = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', notation: 'compact', maximumFractionDigits: 1 });

/** 1250050 → "₱12,500.50" */
export const formatPeso = (cents: number) => peso.format(Number(centsToPesos(cents)));
/** 1250000 → "₱12,500" (dashboard-style, no centavos) */
export const formatPesoWhole = (cents: number) => pesoWhole.format(Math.round(cents / 100));
/** 150000000 → "₱1.5M" */
export const formatPesoCompact = (cents: number) => pesoCompact.format(Math.round(cents / 100)).replace('PHP', '₱');

export const sumCents = (values: number[]) => values.reduce((a, b) => a + b, 0);
