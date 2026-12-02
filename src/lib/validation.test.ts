import { describe, expect, it } from 'vitest';
import { dayOffset } from './manila';
import { loginSchema, quickClientSchema, quickEventSchema, quickTaskSchema } from './validation';

const validClient = { fullName: 'Maria Santos', email: 'maria@example.com', phone: '0917 123 4567', birthDate: '1988-03-14', status: 'Prospect' as const };
const errorOf = (r: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }, field: string) =>
  r.error?.issues.find((i) => i.path[0] === field)?.message;

describe('quickClientSchema', () => {
  it('accepts a valid client', () => {
    expect(quickClientSchema.safeParse(validClient).success).toBe(true);
  });

  it.each([
    ['0917 123 4567', true],
    ['+639171234567', true],
    ['09171234567', true],
    ['0917-123-4567', true],
    ['0817 123 4567', false],
    ['12345', false],
    ['+63 917 123 456', false],
  ])('PH mobile %j → valid=%s', (phone, ok) => {
    expect(quickClientSchema.safeParse({ ...validClient, phone }).success).toBe(ok);
  });

  it('requires a past birth date', () => {
    expect(errorOf(quickClientSchema.safeParse({ ...validClient, birthDate: dayOffset(1) }), 'birthDate')).toMatch(/past/);
    expect(quickClientSchema.safeParse({ ...validClient, birthDate: dayOffset(-1) }).success).toBe(true);
  });

  it('rejects bad email and short names with field-level messages', () => {
    const r = quickClientSchema.safeParse({ ...validClient, email: 'nope', fullName: 'A' });
    expect(errorOf(r, 'email')).toMatch(/valid email/);
    expect(errorOf(r, 'fullName')).toMatch(/full name/);
  });
});

describe('quickTaskSchema (3–120 char title)', () => {
  const base = { title: 'Call client', clientName: '', dueDate: dayOffset(0), dueTime: '', priority: 'High', category: 'Follow-up' };
  it('accepts valid', () => expect(quickTaskSchema.safeParse(base).success).toBe(true));
  it('rejects 2-char and 121-char titles', () => {
    expect(quickTaskSchema.safeParse({ ...base, title: 'ab' }).success).toBe(false);
    expect(quickTaskSchema.safeParse({ ...base, title: 'x'.repeat(121) }).success).toBe(false);
    expect(quickTaskSchema.safeParse({ ...base, title: 'x'.repeat(120) }).success).toBe(true);
  });
  it('requires a due date', () => expect(quickTaskSchema.safeParse({ ...base, dueDate: '' }).success).toBe(false));
});

describe('quickEventSchema', () => {
  const base = { type: 'Meeting', clientName: 'Maria Santos', title: 'Review', date: dayOffset(1), time: '', detail: '' };
  it('accepts today and future', () => {
    expect(quickEventSchema.safeParse({ ...base, date: dayOffset(0) }).success).toBe(true);
    expect(quickEventSchema.safeParse(base).success).toBe(true);
  });
  it('takes an optional time, but only a real one', () => {
    expect(quickEventSchema.safeParse({ ...base, time: '14:30' }).success).toBe(true);
    expect(errorOf(quickEventSchema.safeParse({ ...base, time: '25:00' }), 'time')).toMatch(/valid time/);
  });
  it('rejects past appointments', () => {
    expect(errorOf(quickEventSchema.safeParse({ ...base, date: dayOffset(-1) }), 'date')).toMatch(/past/);
  });
});

describe('auth schemas', () => {
  it('login requires valid email and 6+ char password', () => {
    expect(loginSchema.safeParse({ email: 'a@b.ph', password: '123456', remember: true }).success).toBe(true);
    expect(loginSchema.safeParse({ email: 'a@b.ph', password: '12345', remember: true }).success).toBe(false);
    expect(loginSchema.safeParse({ email: 'bad', password: '123456', remember: true }).success).toBe(false);
  });
});
