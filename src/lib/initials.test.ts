import { describe, expect, it } from 'vitest';
import { initials } from './utils';

describe('initials', () => {
  it('uses the first and last name', () => {
    expect(initials('Danina Roselle Matulac')).toBe('DM');
    expect(initials('Maria Santos')).toBe('MS');
    expect(initials('  maria   de la cruz ')).toBe('MC');
    expect(initials('Maria')).toBe('M');
    expect(initials('')).toBe('');
  });
});
