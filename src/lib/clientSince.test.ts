import { describe, expect, it } from 'vitest';
import { clientSinceFromYear, clientSinceYears } from './clientSince';

describe('client since years', () => {
  it('lists 2015 up to the current year, newest first', () => {
    const years = clientSinceYears('2026-11-28');
    expect(years[0]).toBe(2026);
    expect(years[years.length - 1]).toBe(2015);
    expect(years).toHaveLength(12);
  });

  it('turns a year into a date: keeps an unchanged date, today for this year, else Jan 1', () => {
    expect(clientSinceFromYear(2019, '2019-06-14', '2026-11-28')).toBe('2019-06-14');
    expect(clientSinceFromYear(2026, undefined, '2026-11-28')).toBe('2026-11-28');
    expect(clientSinceFromYear(2016, '2019-06-14', '2026-11-28')).toBe('2016-01-01');
  });
});
