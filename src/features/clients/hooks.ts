import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/services';
import type { NewClientInput } from '@/services/contracts';
import type { ClientInput, ClientListParams, DependentInput, DocumentInput } from '@/types/clients';
import { invalidateCrmData } from '@/lib/invalidate';
import { queryKeys } from '@/lib/queryKeys';

export function useClients(params: ClientListParams) {
  return useQuery({ queryKey: queryKeys.clients.list(params), queryFn: () => api.clients.list(params), placeholderData: keepPreviousData });
}

export function useClient(id: string | undefined) {
  return useQuery({ queryKey: queryKeys.clients.detail(id ?? ''), queryFn: () => api.clients.get(id!), enabled: !!id, retry: false });
}

export function useClientTags() {
  return useQuery({ queryKey: queryKeys.clients.tags, queryFn: () => api.clients.tags(), staleTime: 60_000 });
}

/** Every client write refreshes client lists/details plus the dashboard figures derived from them. */
function useClientMutation<TArg, TResult>(fn: (arg: TArg) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => invalidateCrmData(qc) });
}

export const useQuickCreateClient = () => useClientMutation((input: NewClientInput) => api.clients.quickCreate(input));
export const useCreateClient = () => useClientMutation(({ input, allowDuplicate }: { input: ClientInput; allowDuplicate?: boolean }) => api.clients.create(input, { allowDuplicate }));
export const useUpdateClient = () => useClientMutation(({ id, input }: { id: string; input: ClientInput }) => api.clients.update(id, input));
export const useArchiveClient = () => useClientMutation(({ id, force }: { id: string; force?: boolean }) => api.clients.archive(id, { force }));
export const useRestoreClient = () => useClientMutation((id: string) => api.clients.restore(id));
/** Does not wait for the refetch, so the page can leave the deleted client before its detail query 404s. */
export const useDeleteClient = () => {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => api.clients.remove(id), onSuccess: () => void invalidateCrmData(qc) });
};
export const useConvertClient = () => useClientMutation((id: string) => api.clients.convert(id));
export const useAddNote = () => useClientMutation(({ id, body }: { id: string; body: string }) => api.clients.addNote(id, body));
export const useRemoveNote = () => useClientMutation(({ id, noteId }: { id: string; noteId: string }) => api.clients.removeNote(id, noteId));
export const useAddDependent = () => useClientMutation(({ id, input }: { id: string; input: DependentInput }) => api.clients.addDependent(id, input));
export const useRemoveDependent = () => useClientMutation(({ id, dependentId }: { id: string; dependentId: string }) => api.clients.removeDependent(id, dependentId));
export const useAddDocument = () => useClientMutation(({ id, input }: { id: string; input: DocumentInput }) => api.clients.addDocument(id, input));
export const useRemoveDocument = () => useClientMutation(({ id, documentId }: { id: string; documentId: string }) => api.clients.removeDocument(id, documentId));
export const useBulkAddTag = () => useClientMutation(({ ids, tag }: { ids: string[]; tag: string }) => api.clients.bulkAddTag(ids, tag));
