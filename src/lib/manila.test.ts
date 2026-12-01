import { describe, expect, it } from 'vitest';
import { addDays, ageOn, dayOffset, daysFromToday, diffDays, isLeapYear, isValidISODate, nextOccurrence, setClock, todayManila } from './manila';

// Manila is UTC+8 with no DST. 2026-11-25T17:00Z is already 2026-11-26 01:00 in Manila.
const freeze = (iso: string) => setClock(() => new Date(iso));

describe('todayManila', () => {
  it('uses the Manila calendar date, not UTC', () => {
    freeze('2026-11-25T17:00:00Z');
    expect(todayManila()).toBe('2026-11-26');
  });

  it('is still the same day just before Manila midnight', () => {
    freeze('2026-11-25T15:59:59Z');
    expect(todayManila()).toBe('2026-11-25');
  });

  it('rolls the year at Manila New Year', () => {
    freeze('2026-12-31T16:00:00Z');
    expect(todayManila()).toBe('2027-01-01');
  });
});

describe('date arithmetic', () => {
  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('diffs whole days', () => {
    expect(diffDays('2026-11-22', '2026-11-27')).toBe(5);
    expect(diffDays('2026-11-27', '2026-11-22')).toBe(-5);
  });

  it('computes days from today and offsets', () => {
    freeze('2026-11-26T01:00:00Z');
    expect(daysFromToday('2026-11-26')).toBe(0);
    expect(daysFromToday('2026-11-21')).toBe(-5);
    expect(dayOffset(7)).toBe('2026-12-03');
  });
});

describe('validation', () => {
  it('accepts real dates and rejects impossible ones', () => {
    expect(isValidISODate('2024-02-29')).toBe(true);
    expect(isValidISODate('2026-02-29')).toBe(false);
    expect(isValidISODate('2026-13-01')).toBe(false);
    expect(isValidISODate('26-01-01')).toBe(false);
  });

  it('knows leap years', () => {
    expect([2024, 2000].every(isLeapYear)).toBe(true);
    expect([2026, 1900].some(isLeapYear)).toBe(false);
  });
});

describe('nextOccurrence (BR-BDA-03: Feb 29 observed Feb 28 in non-leap years)', () => {
  it('returns later this year when the date has not passed', () => {
    expect(nextOccurrence('1988-03-14', '2026-11-26')).toEqual({ date: '2027-03-14', year: 2027, count: 39 });
    expect(nextOccurrence('1988-12-01', '2026-11-26')).toEqual({ date: '2026-12-01', year: 2026, count: 38 });
  });

  it('returns today when the occurrence is today', () => {
    expect(nextOccurrence('1990-11-26', '2026-11-26').date).toBe('2026-11-26');
  });

  it('observes Feb 29 on Feb 28 in non-leap years', () => {
    expect(nextOccurrence('1992-02-29', '2026-01-10').date).toBe('2026-02-28');
  });

  it('keeps Feb 29 in leap years', () => {
    expect(nextOccurrence('1992-02-29', '2027-11-01').date).toBe('2028-02-29');
  });

  it('rolls into next year after the date passed', () => {
    expect(nextOccurrence('1985-01-05', '2026-11-26').date).toBe('2027-01-05');
  });
});

describe('ageOn', () => {
  it('counts completed years only', () => {
    expect(ageOn('1988-03-14', '2026-03-13')).toBe(37);
    expect(ageOn('1988-03-14', '2026-03-14')).toBe(38);
  });
});

describe('scheduled email moments (Manila time)', () => {
  it('normalizes, validates and formats a send-at moment', async () => {
    const { normalizeScheduleAt, formatScheduleAt, nowManilaMinute, setClock: set } = await import('./manila');
    expect(normalizeScheduleAt('2026-12-05T15:30')).toBe('2026-12-05T15:30');
    expect(normalizeScheduleAt('2026-12-05')).toBe('2026-12-05T08:00'); // a bare date means 8:00 AM
    expect(normalizeScheduleAt('2026-02-30T10:00')).toBeNull();
    expect(normalizeScheduleAt('2026-12-05T24:00')).toBeNull();
    expect(formatScheduleAt('2026-12-05T15:30')).toBe('Dec 5, 2026, 3:30 PM');
    expect(formatScheduleAt('2026-12-05T00:05', false)).toBe('Dec 5, 12:05 AM');
    set(() => new Date('2026-12-01T04:28:00Z')); // 12:28 PM in Manila
    expect(nowManilaMinute()).toBe('2026-12-01T12:28');
    set(null);
  });
});
