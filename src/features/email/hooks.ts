import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/services';
import { invalidateCrmData } from '@/lib/invalidate';

/** Prepares a reminder draft for approval. Never sends (BR-SAFE-02). */
export function usePrepareReminderDraft() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (installmentId: string) => api.email.prepareReminderDraft(installmentId), onSuccess: () => invalidateCrmData(qc) });
}
