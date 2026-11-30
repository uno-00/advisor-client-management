import { describe, expect, it } from 'vitest';
import { centsToPesos, formatPeso, formatPesoWhole, pesosToCents, sumCents } from './money';

describe('pesosToCents', () => {
  it.each([
    ['12500.50', 1250050],
    ['₱12,500.50', 1250050],
    ['PHP 12,500', 1250000],
    ['0.1', 10],
    ['0.07', 7],
    ['19.99', 1999],
    [100, 10000],
    ['-5.25', -525],
  ])('parses %j → %i centavos', (input, expected) => {
    expect(pesosToCents(input as string | number)).toBe(expected);
  });

  it('avoids floating-point drift (0.1 + 0.2 style amounts)', () => {
    expect(pesosToCents('1.10')! + pesosToCents('2.20')!).toBe(330);
  });

  it.each(['', 'abc', '12.345', '1.2.3', '--5', '12,50,0x'])('rejects %j', (input) => {
    expect(pesosToCents(input)).toBeNull();
  });
});

describe('centsToPesos / formatting', () => {
  it('round-trips', () => {
    expect(centsToPesos(1250050)).toBe('12500.50');
    expect(centsToPesos(5)).toBe('0.05');
    expect(centsToPesos(-525)).toBe('-5.25');
    expect(pesosToCents(centsToPesos(987654))).toBe(987654);
  });

  it('formats as PHP', () => {
    expect(formatPeso(1250050)).toBe('₱12,500.50');
    expect(formatPesoWhole(1250050)).toBe('₱12,501');
  });

  it('sums integers exactly', () => {
    expect(sumCents([1999, 1, 500])).toBe(2500);
  });
});
