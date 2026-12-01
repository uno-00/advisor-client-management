// Live builds use this instead of the demo adapter (see vite.config.ts): the demo code and its made-up sample data
// are left out of the files the browser downloads, so nothing of them can be seen with "Inspect". The live app only
// talks to the server (liveApi); if anything ever reached for the demo adapter here, it fails loudly.
import type { Api } from '@/services/contracts';

export const mockApi = new Proxy({} as Api, {
  get() {
    throw new Error('Demo mode is not part of the live app.');
  },
});
