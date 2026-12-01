import type { PlanCharge, ReplyInput } from '@/types/modules';
// Query + mutation hooks for the modules after Policies. Every write refreshes all CRM data (see invalidateCrmData),
// so badges, dashboard KPIs, client profiles and reports stay consistent with what was just changed.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { api, isLiveApi } from '@/services';
import { invalidateCrmData } from '@/lib/invalidate';
import type { NewTaskInput } from '@/services/contracts';
import type { DocumentCategory, OpportunityStage } from '@/types/domain';
import type {
  AdvisorSettings, AfterSalesInput, ClientUpdateInput, CelebrationListParams, ComposeInput, DeliveryMethod, DeliveryStatus, DraftListParams, FollowUpInput, ImportRowInput, LapseListParams,
  NewBusinessInput, NewBusinessStage, OpportunityInput, PaymentListParams, RecordPaymentInput, ReviewStatus, TaskListParams, TemplateInput,
} from '@/types/modules';

export function useCrmMutation<TArg, TResult>(fn: (arg: TArg) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => invalidateCrmData(qc) });
}

type FileMeta = { name: string; sizeBytes: number; mimeType: string };

/* ---- Premium Payments ---- */
export const usePayments = (p: PaymentListParams) => useQuery({ queryKey: ['payments', 'list', p], queryFn: () => api.payments.list(p), placeholderData: keepPreviousData });
export const usePaymentSummary = () => useQuery({ queryKey: ['payments', 'summary'], queryFn: () => api.payments.summary() });
export const useRecordPayment = () => useCrmMutation(({ installmentId, input }: { installmentId: string; input: RecordPaymentInput }) => api.payments.record(installmentId, input));
export const useVerifyPayment = () => useCrmMutation(({ installmentId, paymentId }: { installmentId: string; paymentId: string }) => api.payments.verify(installmentId, paymentId));
export const useRemovePayment = () => useCrmMutation(({ installmentId, paymentId }: { installmentId: string; paymentId: string }) => api.payments.removePayment(installmentId, paymentId));

/* ---- Anticipated Lapses ---- */
export const useLapses = (p: LapseListParams) => useQuery({ queryKey: ['lapses', p], queryFn: () => api.lapses.list(p), placeholderData: keepPreviousData });
export const useFollowUps = (installmentId: string | undefined) => useQuery({ queryKey: ['lapses', 'followUps', installmentId], queryFn: () => api.lapses.followUps(installmentId!), enabled: !!installmentId });
export const useAddFollowUp = () => useCrmMutation(({ installmentId, input }: { installmentId: string; input: FollowUpInput }) => api.lapses.addFollowUp(installmentId, input));
export const usePrepareReminder = () => useCrmMutation((installmentId: string) => api.email.prepareReminderDraft(installmentId));

/* ---- Birthdays & Anniversaries ---- */
export const useCelebrations = (p: CelebrationListParams) => useQuery({ queryKey: ['celebrations', p], queryFn: () => api.celebrations.list(p), placeholderData: keepPreviousData });
export const usePrepareGreeting = () => useCrmMutation((key: string) => api.celebrations.prepareGreeting(key));

/* ---- Client updates (mass email with a picture) ---- */
export const useClientUpdates = () => useQuery({ queryKey: ['clientUpdates'], queryFn: () => api.clientUpdates.list() });
export const useSaveClientUpdate = () => useCrmMutation((input: ClientUpdateInput) => api.clientUpdates.save(input));
export const useSendClientUpdate = () => useCrmMutation((id: string) => api.clientUpdates.send(id, { confirmed: true }));
export const useRemoveClientUpdate = () => useCrmMutation((id: string) => api.clientUpdates.remove(id));

/* ---- Policy Review ---- */
export const useReviews = (p: { status?: ReviewStatus | 'all' | 'overdue'; q?: string }) => useQuery({ queryKey: ['reviews', p], queryFn: () => api.reviews.list(p), placeholderData: keepPreviousData });
export const useScheduleReview = () => useCrmMutation(({ id, date }: { id: string; date: string }) => api.reviews.schedule(id, date));
export const useCompleteReview = () => useCrmMutation(({ id, outcome, notes }: { id: string; outcome: string; notes?: string }) => api.reviews.complete(id, { outcome, notes }));
export const useSkipReview = () => useCrmMutation(({ id, reason }: { id: string; reason: string }) => api.reviews.skip(id, reason));
export const useReopenReview = () => useCrmMutation((id: string) => api.reviews.reopen(id));

/* ---- Policy Delivery ---- */
export const useDeliveries = (p: { status?: DeliveryStatus | 'all'; q?: string }) => useQuery({ queryKey: ['deliveries', p], queryFn: () => api.deliveries.list(p), placeholderData: keepPreviousData });
export const useScheduleDelivery = () => useCrmMutation(({ id, date, method }: { id: string; date: string; method: DeliveryMethod }) => api.deliveries.schedule(id, { date, method }));
export const useMarkDelivered = () => useCrmMutation(({ id, date }: { id: string; date: string }) => api.deliveries.markDelivered(id, date));
export const useAttachSigned = () => useCrmMutation(({ id, file }: { id: string; file: FileMeta }) => api.deliveries.attachSigned(id, file));

/* ---- After Sales ---- */
export const useAfterSales = (p: { status?: 'open' | 'done' | 'all' | 'overdue'; q?: string }) => useQuery({ queryKey: ['afterSales', p], queryFn: () => api.afterSales.list(p), placeholderData: keepPreviousData });
export const useCreateAfterSales = () => useCrmMutation((input: AfterSalesInput) => api.afterSales.create(input));
export const useCompleteAfterSales = () => useCrmMutation(({ id, notes }: { id: string; notes?: string }) => api.afterSales.complete(id, notes));
export const useReopenAfterSales = () => useCrmMutation((id: string) => api.afterSales.reopen(id));
export const useRemoveAfterSales = () => useCrmMutation((id: string) => api.afterSales.remove(id));

/* ---- New Business ---- */
export const useNewBusiness = (p: { stage?: NewBusinessStage | 'all'; q?: string }) => useQuery({ queryKey: ['newBusiness', p], queryFn: () => api.newBusiness.list(p), placeholderData: keepPreviousData });
export const useCreateNewBusiness = () => useCrmMutation((input: NewBusinessInput) => api.newBusiness.create(input));
export const useSetNewBusinessStage = () => useCrmMutation(({ id, stage }: { id: string; stage: NewBusinessStage }) => api.newBusiness.setStage(id, stage));
export const useToggleRequirement = () => useCrmMutation(({ id, requirementId }: { id: string; requirementId: string }) => api.newBusiness.toggleRequirement(id, requirementId));
export const useSetMedicalRequired = () => useCrmMutation(({ id, required }: { id: string; required: boolean }) => api.newBusiness.setMedicalRequired(id, required));

/* ---- Pipeline ---- */
export const usePipeline = () => useQuery({ queryKey: ['pipeline'], queryFn: () => api.pipeline.list() });
export const useCreateOpportunity = () => useCrmMutation((input: OpportunityInput) => api.pipeline.create(input));
export const useRemoveOpportunity = () => useCrmMutation((id: string) => api.pipeline.remove(id));
/** Optimistic: the card moves immediately and snaps back if the server refuses. */
export function useMoveOpportunity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, stage, reason }: { id: string; stage: OpportunityStage; reason?: string }) => api.pipeline.move(id, stage, reason),
    onMutate: async ({ id, stage }) => {
      await qc.cancelQueries({ queryKey: ['pipeline'] });
      const prev = qc.getQueryData<Awaited<ReturnType<typeof api.pipeline.list>>>(['pipeline']);
      if (prev) qc.setQueryData(['pipeline'], prev.map((o) => (o.id === id ? { ...o, stage } : o)));
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(['pipeline'], ctx.prev);
    },
    onSettled: () => invalidateCrmData(qc),
  });
}

/* ---- Tasks ---- */
export const useTaskList = (p: TaskListParams) => useQuery({ queryKey: ['tasks', 'list', p], queryFn: () => api.tasks.list(p), placeholderData: keepPreviousData });
export const useCreateTaskM = () => useCrmMutation((input: NewTaskInput) => api.tasks.create(input));
export const useCompleteTaskM = () => useCrmMutation((id: string) => api.tasks.complete(id));
export const useReopenTaskM = () => useCrmMutation((id: string) => api.tasks.reopen(id));
export const useRescheduleTaskM = () => useCrmMutation(({ id, dueDate }: { id: string; dueDate: string }) => api.tasks.reschedule(id, dueDate));
export const useRemoveTaskM = () => useCrmMutation((id: string) => api.tasks.remove(id));

/* ---- Email Center ---- */
export const useDrafts = (p: DraftListParams) => useQuery({ queryKey: ['email', 'drafts', p], queryFn: () => api.email.drafts(p), placeholderData: keepPreviousData });
export const useTemplates = () => useQuery({ queryKey: ['email', 'templates'], queryFn: () => api.email.templates() });
export const useCompose = () => useCrmMutation((input: ComposeInput) => api.email.compose(input));
export const useUpdateDraft = () => useCrmMutation(({ id, subject, body }: { id: string; subject: string; body: string }) => api.email.updateDraft(id, { subject, body }));
export const useApproveDraft = () => useCrmMutation(({ id, scheduledFor }: { id: string; scheduledFor?: string }) => api.email.approve(id, { scheduledFor }));
export const useRejectDraft = () => useCrmMutation(({ id, reason }: { id: string; reason?: string }) => api.email.reject(id, reason));
export const useCancelDraft = () => useCrmMutation((id: string) => api.email.cancel(id));
export const useSendDraft = () => useCrmMutation((id: string) => api.email.send(id));
// Clients' replies (conversations started in AdvisorDesk). Refreshed every minute while open.
export const useReplies = (p: { status?: 'all' | 'unread'; q?: string } = {}) => useQuery({ queryKey: ['email', 'replies', p], queryFn: () => api.email.replies(p), refetchInterval: 30_000, placeholderData: keepPreviousData });
export const useMarkReplyRead = () => useCrmMutation((id: string) => api.email.markReplyRead(id));
export const useAnswerReply = () => useCrmMutation(({ id, input }: { id: string; input: ReplyInput }) => api.email.answerReply(id, input));
export const useCheckReplies = () => useCrmMutation(() => api.email.checkReplies());

/**
 * Near real time: while a replies view is open (and the browser tab is visible), ask the server to check the mailbox
 * every 20 seconds; new replies appear right away with a notice. The server also checks every minute on its own.
 */
export function useLiveReplyCheck(active: boolean, onNew?: (count: number) => void) {
  const qc = useQueryClient();
  const onNewRef = useRef(onNew);
  onNewRef.current = onNew;
  useEffect(() => {
    if (!active || !isLiveApi) return;
    let stopped = false;
    const tick = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const r = await api.email.checkReplies({ minSeconds: 15 });
        if (!stopped && r.saved > 0) {
          await invalidateCrmData(qc);
          onNewRef.current?.(r.saved);
        }
      } catch {
        /* the next tick tries again; the server also checks every minute */
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 20_000);
    const onVisible = () => document.visibilityState === 'visible' && void tick();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [active, qc]);
}
export const useConversations = (clientId: string | undefined) => useQuery({ queryKey: ['email', 'conversations', clientId], queryFn: () => api.email.conversations(clientId!), enabled: !!clientId, refetchInterval: 30_000 });
export const useMarkConversationsRead = () => useCrmMutation((clientId: string) => api.email.markConversationsRead(clientId));
// Messages page
export const useMessages = (p: { status?: 'all' | 'unread'; q?: string } = {}) => useQuery({ queryKey: ['email', 'messages', p], queryFn: () => api.email.messages(p), refetchInterval: 30_000, placeholderData: keepPreviousData });
export const useMessageThread = (key: string | null) => useQuery({ queryKey: ['email', 'message-thread', key], queryFn: () => api.email.messageThread(key!), enabled: !!key, refetchInterval: 30_000 });
export const useMarkThreadRead = () => useCrmMutation((key: string) => api.email.markThreadRead(key));
export const useSaveAttachment = () => useCrmMutation(({ replyId, index, category }: { replyId: string; index: number; category: DocumentCategory }) => api.email.saveAttachment(replyId, index, category));
export const useSaveTemplate = () => useCrmMutation((input: TemplateInput) => api.email.saveTemplate(input));
export const useRemoveTemplate = () => useCrmMutation((id: string) => api.email.removeTemplate(id));

/* ---- Reports ---- */
export const useReport = (months: 3 | 6 | 12) => useQuery({ queryKey: ['reports', months], queryFn: () => api.reports.overview(months), placeholderData: keepPreviousData });

/* ---- Settings ---- */
export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: () => api.settings.get() });
export const useUpdateProfile = () => useCrmMutation((p: AdvisorSettings['profile']) => api.settings.updateProfile(p));
export const useUpdateAutomation = () => useCrmMutation((a: Omit<AdvisorSettings['automation'], 'requireApproval'>) => api.settings.updateAutomation(a));
export const useUpdateTarget = () => useCrmMutation((cents: number) => api.settings.updateTarget(cents));
export const useUpdatePlanCharges = () => useCrmMutation((rows: PlanCharge[]) => api.settings.updatePlanCharges(rows));
export const useAutomationStatus = () => useQuery({ queryKey: ['settings', 'automation-status'], queryFn: () => api.settings.automationStatus() });
export const useRunAutomation = () => useCrmMutation(() => api.settings.runAutomation());
export const usePauseAutomation = () => useCrmMutation((paused: boolean) => api.settings.pauseAutomation(paused));
export const useImports = () => useQuery({ queryKey: ['settings', 'imports'], queryFn: () => api.settings.imports() });
export const usePreviewImport = () => useMutation({ mutationFn: (rows: ImportRowInput[]) => api.settings.previewImport(rows) });
export const useRunImport = () => useCrmMutation(({ fileName, rows }: { fileName: string; rows: ImportRowInput[] }) => api.settings.runImport(fileName, rows));
export const useBackups = () => useQuery({ queryKey: ['settings', 'backups'], queryFn: () => api.settings.backups() });
export const useCreateBackup = () => useCrmMutation(() => api.settings.createBackup());
export const useAudit = () => useQuery({ queryKey: ['settings', 'audit'], queryFn: () => api.settings.audit() });
export const useChangePassword = () => useMutation({ mutationFn: (i: { current: string; next: string }) => api.settings.changePassword(i) });

/* ---- Shared pickers ---- */
export const useClientOptions = () => useQuery({ queryKey: ['clients', 'options'], queryFn: () => api.clients.listAll({}), staleTime: 30_000 });
export const usePolicyOptions = (ownerId?: string) => useQuery({ queryKey: ['policies', 'options', ownerId], queryFn: () => api.policies.listAll({ ownerId }), enabled: !!ownerId });
