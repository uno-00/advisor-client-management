// Shared plumbing for mock adapters: simulated latency and a small mutable "server state".
// Mock adapters are the only code allowed to import from `@/data/mock`.

export const MOCK_LATENCY_MS = 250;

export function simulate<T>(produce: () => T, ms: number = MOCK_LATENCY_MS): Promise<T> {
  return new Promise((resolve, reject) =>
    setTimeout(() => {
      try {
        resolve(structuredClone(produce()));
      } catch (e) {
        reject(e);
      }
    }, ms),
  );
}

const SESSION_KEY = 'crm.session';

/** Mock session persisted in localStorage (try/catch: it can be unavailable in private windows). */
export const mockSession = {
  isSignedIn(): boolean {
    try {
      return localStorage.getItem(SESSION_KEY) !== 'signed-out';
    } catch {
      return true;
    }
  },
  signIn() {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch {
      /* ignore */
    }
  },
  signOut() {
    try {
      localStorage.setItem(SESSION_KEY, 'signed-out');
    } catch {
      /* ignore */
    }
  },
};
