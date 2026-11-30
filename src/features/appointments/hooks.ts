import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/services';
import type { Appointment } from '@/types/domain';
import { invalidateCrmData } from '@/lib/invalidate';

export function useCreateAppointment() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (input: Omit<Appointment, 'id'>) => api.appointments.create(input), onSuccess: () => invalidateCrmData(qc) });
}
