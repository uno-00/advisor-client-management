import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/services';
import { queryKeys } from '@/lib/queryKeys';

export function useNotifications() {
  return useQuery({ queryKey: queryKeys.notifications.all, queryFn: () => api.notifications.list(), refetchInterval: 60_000 });
}

function useNotificationMutation<TArg>(fn: (arg: TArg) => Promise<void>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.notifications.all }) });
}

export const useMarkNotificationRead = () => useNotificationMutation((id: string) => api.notifications.markRead(id));
export const useMarkAllNotificationsRead = () => useNotificationMutation(() => api.notifications.markAllRead());
export const useDismissNotification = () => useNotificationMutation((id: string) => api.notifications.dismiss(id));
