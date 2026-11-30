// Central TanStack Query key factory. One entry per resource; modules extend this as they are built.
export const queryKeys = {
  auth: { me: ['auth', 'me'] as const },
  system: { status: ['system', 'status'] as const },
  search: (q: string) => ['search', q] as const,
  dashboard: {
    all: ['dashboard'] as const,
    summary: ['dashboard', 'summary'] as const,
    panels: ['dashboard', 'panels'] as const,
    charts: ['dashboard', 'charts'] as const,
  },
  notifications: { all: ['notifications'] as const },
  clients: {
    all: ['clients'] as const,
    list: (params: unknown) => ['clients', 'list', params] as const,
    detail: (id: string) => ['clients', 'detail', id] as const,
    tags: ['clients', 'tags'] as const,
  },
  policies: {
    all: ['policies'] as const,
    list: (params: unknown) => ['policies', 'list', params] as const,
    detail: (id: string) => ['policies', 'detail', id] as const,
    owners: ['policies', 'owners'] as const,
  },
  fundPrices: ['fund-prices'] as const,
};
