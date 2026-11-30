// Philippine mobile numbers. Stored/compared in the local 11-digit form `09XXXXXXXXX`.

/** "+63 917 123 4567" | "0917-123-4567" | "9171234567" → "09171234567" (digits only). Returns '' for empty input. */
export function normalizePhone(input: string): string {
  const digits = input.replace(/[^\d+]/g, '');
  if (digits.startsWith('+63')) return `0${digits.slice(3)}`;
  if (digits.startsWith('63') && digits.length === 12) return `0${digits.slice(2)}`;
  if (/^9\d{9}$/.test(digits)) return `0${digits}`;
  return digits;
}

export const isPhMobile = (input: string) => /^09\d{9}$/.test(normalizePhone(input));

/** "09171234567" → "0917 123 4567" for display. Non-mobile values are returned unchanged. */
export function formatPhone(input: string): string {
  const n = normalizePhone(input);
  return /^09\d{9}$/.test(n) ? `${n.slice(0, 4)} ${n.slice(4, 7)} ${n.slice(7)}` : input;
}
