import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/services';
import type { ImportReportInput, PolicyDocumentInput, PolicyInput, PolicyListParams, StatusChangeInput } from '@/types/policies';
import { invalidateCrmData } from '@/lib/invalidate';
import type { FundPricesOverview } from '@/types/domain';
import { queryKeys } from '@/lib/queryKeys';

export function usePolicies(params: PolicyListParams) {
  return useQuery({ queryKey: queryKeys.policies.list(params), queryFn: () => api.policies.list(params), placeholderData: keepPreviousData });
}

export function usePolicy(id: string | undefined) {
  return useQuery({ queryKey: queryKeys.policies.detail(id ?? ''), queryFn: () => api.policies.get(id!), enabled: !!id, retry: false });
}

export function usePolicyOwners() {
  return useQuery({ queryKey: queryKeys.policies.owners, queryFn: () => api.policies.owners(), staleTime: 30_000 });
}

/** Every policy write refreshes policy + client views and the dashboard figures derived from them. */
function usePolicyMutation<TArg, TResult>(fn: (arg: TArg) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => invalidateCrmData(qc) });
}

export const useCreatePolicy = () => usePolicyMutation((input: PolicyInput) => api.policies.create(input));
export const useUpdatePolicy = () => usePolicyMutation(({ id, input }: { id: string; input: PolicyInput }) => api.policies.update(id, input));
export const useChangePolicyStatus = () => usePolicyMutation(({ id, input }: { id: string; input: StatusChangeInput }) => api.policies.changeStatus(id, input));
export const useAddPolicyDocument = () => usePolicyMutation(({ id, input }: { id: string; input: PolicyDocumentInput }) => api.policies.addDocument(id, input));
export const useRemovePolicyDocument = () => usePolicyMutation(({ id, documentId }: { id: string; documentId: string }) => api.policies.removeDocument(id, documentId));
/** PRULink Peso Fund prices (the server updates them from Pru Life UK's website when they are a few hours old). */
export function useFundPrices() {
  return useQuery({ queryKey: queryKeys.fundPrices, queryFn: () => api.fundPrices.overview(), staleTime: 15 * 60_000, refetchInterval: 60 * 60_000 });
}

export function useRefreshFundPrices() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.fundPrices.refresh(),
    onSuccess: (data: FundPricesOverview) => qc.setQueryData(queryKeys.fundPrices, data),
  });
}

export const useImportPolicyReport = () => usePolicyMutation((input: ImportReportInput) => api.policies.importReport(input));
