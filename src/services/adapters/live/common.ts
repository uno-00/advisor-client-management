// Helpers shared by the live adapters. The Laravel API wraps every success as `{ data, meta? }`.
import { http, type Query } from '@/services/http/client';
import type { Paginated } from '@/types/clients';

interface Envelope<T> {
  data: T;
  meta?: Paginated<unknown>['meta'];
}

/** Any params object → query string values (booleans/numbers are stringified by the client). */
export const q = (params?: object): Query => (params ?? {}) as Query;

export const get = async <T>(path: string, params?: object): Promise<T> => (await http.get<Envelope<T>>(path, { query: q(params) })).data;

export const getPage = async <T>(path: string, params?: object): Promise<Paginated<T>> => {
  const res = await http.get<Envelope<T[]>>(path, { query: q(params) });
  return { data: res.data, meta: res.meta! };
};

export const post = async <T = void>(path: string, body?: unknown): Promise<T> => {
  const res = await http.post<Envelope<T> | undefined>(path, body ?? {});
  return res?.data as T;
};

export const put = async <T = void>(path: string, body?: unknown): Promise<T> => {
  const res = await http.put<Envelope<T> | undefined>(path, body ?? {});
  return res?.data as T;
};

export const del = async (path: string): Promise<void> => {
  await http.delete<void>(path);
};

export const enc = encodeURIComponent;
