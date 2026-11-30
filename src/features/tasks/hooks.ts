import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/services';
import type { NewTaskInput } from '@/services/contracts';
import { invalidateCrmData } from '@/lib/invalidate';

export function useCreateTask() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (input: NewTaskInput) => api.tasks.create(input), onSuccess: () => invalidateCrmData(qc) });
}

export function useCompleteTask() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => api.tasks.complete(id), onSuccess: () => invalidateCrmData(qc) });
}

export function useReopenTask() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => api.tasks.reopen(id), onSuccess: () => invalidateCrmData(qc) });
}

export function useRescheduleTask() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ id, dueDate }: { id: string; dueDate: string }) => api.tasks.reschedule(id, dueDate), onSuccess: () => invalidateCrmData(qc) });
}

export function useDeleteTask() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => api.tasks.remove(id), onSuccess: () => invalidateCrmData(qc) });
}
