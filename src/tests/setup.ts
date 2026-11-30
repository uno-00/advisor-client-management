import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { setClock } from '@/lib/manila';

afterEach(() => {
  cleanup();
  setClock(null); // tests that freeze time must never leak it
});

// jsdom has no ResizeObserver (Recharts' ResponsiveContainer needs one); charts render at 0×0 in tests, which is fine.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;
