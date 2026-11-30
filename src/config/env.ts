// Single place that reads build-time environment. Nothing secret ever belongs here:
// anything prefixed VITE_ is shipped to the browser.
export type ApiMode = 'mock' | 'live';

const rawMode = import.meta.env.VITE_API_MODE;

export const env = {
  /** `mock` = in-memory adapters (Stage A). `live` = Laravel REST API (Stage B). */
  apiMode: (rawMode === 'live' ? 'live' : 'mock') as ApiMode,
  /** Same-site deployment: the SPA and API share an origin, so a relative base works with Sanctum cookies. */
  apiBaseUrl: (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1',
  appName: 'AdvisorDesk',
} as const;
