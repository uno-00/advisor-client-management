import { useQuery } from '@tanstack/react-query';
import { api, isLiveApi } from '@/services';
import { queryKeys } from '@/lib/queryKeys';

/** Automation pause flag and pending email approvals; drives the banners and the Email Center badge. */
export function useSystemStatus() {
  return useQuery({
    queryKey: queryKeys.system.status,
    queryFn: () => api.system.status(),
    refetchInterval: 60_000,
  });
}

/**
 * How "Send" behaves: 'demo' (sample data, nothing leaves), 'off' (real data, but no email service is set up yet,
 * so sending only records the email) or 'on' (approved emails are delivered from the advisor's email account).
 */
export function useEmailDelivery(): 'demo' | 'off' | 'on' {
  const { data } = useSystemStatus();
  if (!isLiveApi) return 'demo';
  return data?.emailDelivery ? 'on' : 'off';
}
