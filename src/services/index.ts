// The only import UI code uses to talk to data:  `import { api } from '@/services'`.
// `mock` = in-memory adapters (tests, offline demo). `live` = Laravel REST API through `http` (real MySQL data).
import { env } from '@/config/env';
import type { Api } from './contracts';
import { mockApi } from './adapters/mock';
import { liveApi } from './adapters/live';

export const api: Api = env.apiMode === 'live' ? liveApi : mockApi;
export const isLiveApi = env.apiMode === 'live';
export type { Api, SearchResult, SystemStatus } from './contracts';
export { ApiError, applyServerErrors, isApiError, userMessage } from './http/errors';
