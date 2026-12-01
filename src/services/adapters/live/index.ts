// Live adapters (Stage B): every Api method calls the Laravel REST API (/api/v1) through `http`.
// Same contract as the mock adapters, so screens work unchanged. All data is the signed-in advisor's own (server-enforced).
import type { Api } from '@/services/contracts';
import { env } from '@/config/env';
import { http } from '@/services/http/client';
import { ApiError, isApiError } from '@/services/http/errors';
import type { TwoFactorRequired, User } from '@/types';
import type { MessagesResult, RepliesResult } from '@/types/modules';
import { del, enc, get, getPage, post, put, q } from './common';

/** The settings form uses `current` / `next`; the API validates `current_password` / `password`. */
function mapPasswordErrors(e: unknown): never {
  if (isApiError(e) && e.isValidation) {
    const errors: Record<string, string[]> = {};
    Object.entries(e.errors).forEach(([k, v]) => {
      const key = k === 'current_password' ? 'current' : k === 'password' || k === 'password_confirmation' ? 'next' : k;
      errors[key] = [...(errors[key] ?? []), ...v];
    });
    throw new ApiError({ status: e.status, code: e.code, message: e.message, errors });
  }
  throw e;
}

export const liveApi: Api = {
  auth: {
    me: async () => {
      try {
        return await get<User>('/auth/me');
      } catch (e) {
        if (isApiError(e) && (e.status === 401 || e.status === 419)) return null; // not signed in
        throw e;
      }
    },
    login: ({ email, password, remember }) => post<User | TwoFactorRequired>('/auth/login', { email, password, remember: remember ?? true }),
    twoFactorChallenge: ({ code, recoveryCode, trustDevice }) => post<User>('/auth/two-factor-challenge', recoveryCode ? { recoveryCode, trustDevice } : { code, trustDevice }),
    twoFactorStatus: () => get('/auth/two-factor'),
    twoFactorSetup: (password) => post('/auth/two-factor/setup', { password }),
    twoFactorConfirm: (code) => post('/auth/two-factor/confirm', { code }),
    twoFactorRecoveryCodes: (password) => post('/auth/two-factor/recovery-codes', { password }),
    twoFactorDisable: async (password) => {
      await http.post('/auth/two-factor/disable', { password });
    },
    logout: async () => {
      await http.post('/auth/logout', {});
    },
    requestPasswordReset: async (email) => {
      await http.post('/auth/forgot-password', { email });
    },
    resetPassword: async ({ token, email, password, passwordConfirmation }) => {
      await http.post('/auth/reset-password', { token, email, password, password_confirmation: passwordConfirmation });
    },
  },

  search: { search: (query) => get('/search', { q: query }) },
  system: { status: () => get('/system/status') },

  dashboard: {
    summary: () => get('/dashboard/summary'),
    panels: () => get('/dashboard/panels'),
    charts: () => get('/dashboard/charts'),
  },

  tasks: {
    list: (params) => get('/tasks', params),
    create: (input) => post('/tasks', input),
    complete: (id) => post(`/tasks/${enc(id)}/complete`),
    reopen: (id) => post(`/tasks/${enc(id)}/reopen`),
    reschedule: (id, dueDate) => post(`/tasks/${enc(id)}/reschedule`, { dueDate }),
    remove: (id) => del(`/tasks/${enc(id)}`),
  },

  clients: {
    list: (params) => getPage('/clients', params),
    listAll: (params) => get('/clients/all', params),
    get: (id) => get(`/clients/${enc(id)}`),
    create: (input, opts) => post('/clients', { ...input, allowDuplicate: !!opts?.allowDuplicate }),
    quickCreate: (input) => post('/clients/quick', input),
    update: (id, input) => put(`/clients/${enc(id)}`, input),
    archive: (id, opts) => post(`/clients/${enc(id)}/archive`, { force: !!opts?.force }),
    restore: (id) => post(`/clients/${enc(id)}/restore`),
    remove: (id) => del(`/clients/${enc(id)}`),
    convert: (id) => post(`/clients/${enc(id)}/convert`),
    addNote: (id, body) => post(`/clients/${enc(id)}/notes`, { body }),
    removeNote: (id, noteId) => del(`/clients/${enc(id)}/notes/${enc(noteId)}`),
    addDependent: (id, input) => post(`/clients/${enc(id)}/dependents`, input),
    removeDependent: (id, dependentId) => del(`/clients/${enc(id)}/dependents/${enc(dependentId)}`),
    addDocument: (id, input) => post(`/clients/${enc(id)}/documents`, input),
    removeDocument: (id, documentId) => del(`/clients/${enc(id)}/documents/${enc(documentId)}`),
    bulkAddTag: (ids, tag) => post('/clients/bulk-tag', { ids, tag }),
    tags: () => get('/clients/tags'),
  },

  policies: {
    list: (params) => getPage('/policies', params),
    listAll: (params) => get('/policies/all', params),
    get: (id) => get(`/policies/${enc(id)}`),
    create: (input) => post('/policies', input),
    update: (id, input) => put(`/policies/${enc(id)}`, input),
    changeStatus: (id, input) => post(`/policies/${enc(id)}/status`, input),
    addDocument: (id, input) => post(`/policies/${enc(id)}/documents`, input),
    removeDocument: (id, documentId) => del(`/policies/${enc(id)}/documents/${enc(documentId)}`),
    owners: () => get('/policies/owners'),
    importReport: (input) => post('/policies/import', input),
  },

  payments: {
    list: (params) => getPage('/payments', params),
    listAll: (params) => get('/payments/all', params),
    summary: () => get('/payments/summary'),
    record: (installmentId, input) => post(`/payments/installments/${enc(installmentId)}`, input),
    verify: (installmentId, paymentId) => post(`/payments/installments/${enc(installmentId)}/payments/${enc(paymentId)}/verify`),
    removePayment: (installmentId, paymentId) => del(`/payments/installments/${enc(installmentId)}/payments/${enc(paymentId)}`),
  },

  lapses: {
    list: (params) => get('/lapses', params),
    followUps: (installmentId) => get(`/lapses/${enc(installmentId)}/follow-ups`),
    addFollowUp: (installmentId, input) => post(`/lapses/${enc(installmentId)}/follow-ups`, input),
  },

  celebrations: {
    list: (params) => get('/celebrations', params),
    prepareGreeting: (key) => post('/celebrations/greeting', { key }),
  },

  reviews: {
    list: (params) => get('/reviews', params),
    create: (input) => post('/reviews', input),
    schedule: (id, date) => post(`/reviews/${enc(id)}/schedule`, { date }),
    complete: (id, input) => post(`/reviews/${enc(id)}/complete`, input),
    skip: (id, reason) => post(`/reviews/${enc(id)}/skip`, { reason }),
    reopen: (id) => post(`/reviews/${enc(id)}/reopen`),
  },

  deliveries: {
    list: (params) => get('/deliveries', params),
    schedule: (id, input) => post(`/deliveries/${enc(id)}/schedule`, input),
    markDelivered: (id, date) => post(`/deliveries/${enc(id)}/delivered`, { date }),
    attachSigned: (id, file) => post(`/deliveries/${enc(id)}/signed`, file),
  },

  afterSales: {
    list: (params) => get('/after-sales', params),
    create: (input) => post('/after-sales', input),
    complete: (id, notes) => post(`/after-sales/${enc(id)}/complete`, { notes }),
    reopen: (id) => post(`/after-sales/${enc(id)}/reopen`),
    remove: (id) => del(`/after-sales/${enc(id)}`),
  },

  newBusiness: {
    list: (params) => get('/new-business', params),
    create: (input) => post('/new-business', input),
    setStage: (id, stage) => post(`/new-business/${enc(id)}/stage`, { stage }),
    toggleRequirement: (id, requirementId) => post(`/new-business/${enc(id)}/requirements/${enc(requirementId)}/toggle`),
    setMedicalRequired: (id, required) => post(`/new-business/${enc(id)}/medical`, { required }),
  },

  pipeline: {
    list: () => get('/pipeline'),
    create: (input) => post('/pipeline', input),
    move: (id, stage, reason) => post(`/pipeline/${enc(id)}/move`, { stage, reason }),
    remove: (id) => del(`/pipeline/${enc(id)}`),
  },

  clientUpdates: {
    list: () => get('/client-updates'),
    save: (input) => post('/client-updates', input),
    send: (id, opts) => post(`/client-updates/${enc(id)}/send`, { confirmed: opts.confirmed === true }),
    remove: (id) => del(`/client-updates/${enc(id)}`),
  },

  reports: { overview: (months) => get('/reports/overview', { months }) },

  settings: {
    get: () => get('/settings'),
    updateProfile: (profile) => put('/settings/profile', profile),
    updateAutomation: (automation) => put('/settings/automation', automation),
    updateTarget: (monthlyApeCents) => put('/settings/target', { monthlyApeCents }),
    updatePlanCharges: (planCharges) => put('/settings/plan-charges', { planCharges }),
    automationStatus: () => get('/settings/automation/status'),
    runAutomation: () => post('/settings/automation/run'),
    pauseAutomation: (paused) => post('/settings/automation/pause', { paused }),
    imports: () => get('/settings/imports'),
    previewImport: (rows) => post('/settings/imports/preview', { rows }),
    runImport: (fileName, rows) => post('/settings/imports', { fileName, rows }),
    backups: () => get('/settings/backups'),
    createBackup: () => post('/settings/backups'),
    audit: () => get('/settings/audit'),
    changePassword: async ({ current, next }) => {
      try {
        await http.put('/auth/password', { current_password: current, password: next, password_confirmation: next });
      } catch (e) {
        mapPasswordErrors(e);
      }
    },
  },

  appointments: { create: (input) => post('/appointments', input) },

  fundPrices: {
    overview: () => get('/fund-prices'),
    refresh: () => post('/fund-prices/refresh'),
  },

  notifications: {
    list: () => get('/notifications'),
    markRead: (id) => post(`/notifications/${enc(id)}/read`),
    markAllRead: () => post('/notifications/read-all'),
    dismiss: (id) => del(`/notifications/${enc(id)}`),
  },

  email: {
    drafts: (params) => get('/email/drafts', params),
    compose: (input) => post('/email/drafts', input),
    updateDraft: (id, input) => put(`/email/drafts/${enc(id)}`, input),
    approve: (id, opts) => post(`/email/drafts/${enc(id)}/approve`, { scheduledFor: opts?.scheduledFor }),
    reject: (id, reason) => post(`/email/drafts/${enc(id)}/reject`, { reason }),
    cancel: (id) => post(`/email/drafts/${enc(id)}/cancel`),
    send: (id) => post(`/email/drafts/${enc(id)}/send`),
    templates: () => get('/email/templates'),
    saveTemplate: (input) => post('/email/templates', input),
    removeTemplate: (id) => del(`/email/templates/${enc(id)}`),
    prepareReminderDraft: (installmentId) => post(`/email/reminders/${enc(installmentId)}`),
    replies: async (params) => {
      const res = await http.get<{ data: RepliesResult['rows']; meta: { unread: number; mailbox: RepliesResult['mailbox'] } }>('/email/replies', { query: q(params) });
      return { rows: res.data, unread: res.meta.unread, mailbox: res.meta.mailbox };
    },
    markReplyRead: (id) => post(`/email/replies/${enc(id)}/read`),
    answerReply: (id, input) => post(`/email/replies/${enc(id)}/reply`, input),
    checkReplies: (opts) => post('/email/replies/check', { minSeconds: opts?.minSeconds ?? 0 }),
    conversations: (clientId) => get(`/clients/${enc(clientId)}/conversations`),
    markConversationsRead: (clientId) => post(`/clients/${enc(clientId)}/conversations/read`),
    messages: async (params) => {
      const res = await http.get<{ data: MessagesResult['rows']; meta: { unread: number; mailbox: MessagesResult['mailbox'] } }>('/messages', { query: q(params) });
      return { rows: res.data, unread: res.meta.unread, mailbox: res.meta.mailbox };
    },
    messageThread: (key) => get('/messages/thread', { key }),
    markThreadRead: (key) => post('/messages/thread/read', { key }),
    attachmentUrl: (replyId, index) => `${env.apiBaseUrl}/email/replies/${enc(replyId)}/attachments/${index}`,
    saveAttachment: (replyId, index, category) => post(`/email/replies/${enc(replyId)}/attachments/${index}/save`, { category }),
  },
};
