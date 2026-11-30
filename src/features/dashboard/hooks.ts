import { useQuery } from '@tanstack/react-query';
import { api } from '@/services';
import { queryKeys } from '@/lib/queryKeys';

export const useDashboardSummary = () => useQuery({ queryKey: queryKeys.dashboard.summary, queryFn: () => api.dashboard.summary() });
export const useDashboardPanels = () => useQuery({ queryKey: queryKeys.dashboard.panels, queryFn: () => api.dashboard.panels() });
export const useDashboardCharts = () => useQuery({ queryKey: queryKeys.dashboard.charts, queryFn: () => api.dashboard.charts() });
