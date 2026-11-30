import { useQuery } from '@tanstack/react-query';
import { api } from '@/services';
import { queryKeys } from '@/lib/queryKeys';

/** Automation pause flag and pending email approvals; drives the banners and the Email Center badge. */
export function useSystemStatus() {
  return useQuery({
    queryKey: queryKeys.system.status,
    queryFn: () => api.system.status(),
    refetchInterval: 60_000,
  });
}
