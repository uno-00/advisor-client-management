import { describe, expect, it } from 'vitest';
import { cn } from './utils';

describe('cn', () => {
  it('lets a later class override a conflicting earlier one', () => {
    expect(cn('block w-full', 'w-48')).toBe('block w-48');
    expect(cn('text-slate-600 hover:bg-slate-100', 'text-white hover:bg-white/10')).toBe('text-white hover:bg-white/10');
  });
  it('treats the app color tokens as colors, not sizes', () => {
    expect(cn('bg-surface', 'bg-field')).toBe('bg-field');
    expect(cn('text-sm text-slate-900', 'text-canvas')).toBe('text-sm text-canvas');
    expect(cn('border border-line', 'border-red-400')).toBe('border border-red-400');
  });
});
