import type { PlanCharge } from '@/types/modules';
import type { FundPricesOverview } from '@/types/domain';
// The API seam. Every adapter (mock now, Laravel later) implements these interfaces, so UI code
// cannot tell the difference. New resources are added here one module at a time.
import type { Notification, Task, TaskCategory, TaskPriority, TwoFactorRequired, TwoFactorSetup, TwoFactorStatus, User } from '@/types';
import type { Appointment, ClientDocument, DocumentCategory, PolicyDocument, PolicyStatus, ClientNote, ClientStatus, Dependent, EmailDraft } from '@/types/domain';
import type { ClientDetail, ClientInput, ClientListParams, ClientRow, DependentInput, DocumentInput, Paginated } from '@/types/clients';
import type { OwnerOption, PolicyDetail, PolicyDocumentInput, PolicyInput, PolicyListParams, PolicyRow, StatusChangeInput, ImportReportInput, ImportReportResult } from '@/types/policies';
import type {
  AdvisorSettings, AfterSalesInput, ClientUpdate, ClientUpdateInput, AfterSalesRow, AuditEntry, AutomationRunSummary, ConversationThread, MailboxStatus, MessagesResult, MessageThread, RepliesResult, ReplyInput, AutomationStatus, BackupRecord, CelebrationListParams, CelebrationRow, ComposeInput, DeliveryMethod, DeliveryRow, DeliveryStatus,
  DraftListParams, DraftRow, EmailTemplate, FollowUpInput, ImportJob, ImportPreview, ImportRowInput, LapseFollowUp, LapseListParams, LapseRow, NewBusinessInput, NewBusinessRow,
  NewBusinessStage, OpportunityInput, OpportunityRow, PaymentListParams, PaymentRow, PaymentSummary, RecordPaymentInput, ReportData, ReviewRow, ReviewStatus, TaskListParams, TemplateInput,
} from '@/types/modules';
import type { Payment, OpportunityStage } from '@/types/domain';
import type { DashboardCharts, DashboardPanels, DashboardSummary } from '@/types/dashboard';

export interface SearchResult {
  id: string;
  label: string;
  sublabel: string;
  group: 'Clients' | 'Policies' | 'Tasks';
  href: string;
}

export interface SystemStatus {
  /** Global "pause all automation" switch (AUT-R5). */
  automationPaused: boolean;
  /** Email drafts waiting for the advisor's approval (BR-EML-01). */
  pendingApprovals: number;
  /** Policies whose premium is unpaid ≥ the configured days past due (flag only, BR-SAFE-01). */
  anticipatedLapses: number;
  /** Pending tasks due today or earlier. */
  tasksDue: number;
  /** True when an email service is set up, so approved emails are really delivered (live backend only). */
  emailDelivery?: boolean;
  /** Clients' replies (to emails sent from AdvisorDesk) not opened yet. */
  unreadReplies?: number;
}

export interface AuthApi {
  /** Returns the signed-in advisor, or null when there is no session. */
  me(): Promise<User | null>;
  /** The advisor, or {twoFactor: true} when two-step sign-in asks for a code next (nobody is signed in yet). */
  login(input: { email: string; password: string; remember?: boolean }): Promise<User | TwoFactorRequired>;
  /** Second step: a 6-digit code from the authenticator app, or a backup code. 409/429 `two_factor_expired`: start again. */
  twoFactorChallenge(input: { code?: string; recoveryCode?: string; trustDevice: boolean }): Promise<User>;
  twoFactorStatus(): Promise<TwoFactorStatus>;
  /** Step 1 of turning it on (needs the password): the secret for the QR code. */
  twoFactorSetup(password: string): Promise<TwoFactorSetup>;
  /** Step 2: the first code turns it on; returns the 10 backup codes (shown once). */
  twoFactorConfirm(code: string): Promise<{ recoveryCodes: string[] }>;
  twoFactorRecoveryCodes(password: string): Promise<{ recoveryCodes: string[] }>;
  twoFactorDisable(password: string): Promise<void>;
  logout(): Promise<void>;
  /** Always resolves, whether or not the account exists (no account enumeration). */
  requestPasswordReset(email: string): Promise<void>;
  /** Sets a new password with the token from the emailed link. 422 (field `email`) when the link is invalid or expired. */
  resetPassword(input: { token: string; email: string; password: string; passwordConfirmation: string }): Promise<void>;
}

export interface SearchApi {
  search(query: string): Promise<SearchResult[]>;
}

export interface SystemApi {
  status(): Promise<SystemStatus>;
}

export interface DashboardApi {
  summary(): Promise<DashboardSummary>;
  panels(): Promise<DashboardPanels>;
  charts(): Promise<DashboardCharts>;
}

export interface NewTaskInput {
  title: string;
  clientName?: string;
  dueDate: string;
  dueTime?: string;
  priority: TaskPriority;
  category: TaskCategory;
}

export interface TasksApi {
  list(params?: TaskListParams): Promise<Task[]>;
  create(input: NewTaskInput): Promise<Task>;
  complete(id: string): Promise<Task>;
  reopen(id: string): Promise<Task>;
  reschedule(id: string, dueDate: string): Promise<Task>;
  remove(id: string): Promise<void>;
}

/** Quick Add payload. */
export interface NewClientInput {
  fullName: string;
  email: string;
  phone: string;
  birthDate: string;
  status: Exclude<ClientStatus, 'inactive'>;
}

export interface ClientsApi {
  list(params?: ClientListParams): Promise<Paginated<ClientRow>>;
  /** Every row matching the filters (no pagination) — used by CSV export. */
  listAll(params?: Omit<ClientListParams, 'page' | 'perPage'>): Promise<ClientRow[]>;
  get(id: string): Promise<ClientDetail>;
  /**
   * Full create. Rejects with 409 `duplicate` (carrying the matches in `errors.duplicate`) unless `allowDuplicate`
   * is true — never silently creates a likely duplicate (BR-CLI-03).
   */
  create(input: ClientInput, opts?: { allowDuplicate?: boolean }): Promise<{ id: string }>;
  /** Minimal create used by Quick Add. */
  quickCreate(input: NewClientInput): Promise<{ id: string }>;
  update(id: string, input: ClientInput): Promise<{ id: string }>;
  /** Archive (soft delete). Rejects with 409 `rule_violation` when active policies exist, unless `force` (BR-POL-05). */
  archive(id: string, opts?: { force?: boolean }): Promise<void>;
  restore(id: string): Promise<void>;
  /** Permanent delete of an archived client; 409 `rule_violation` (BR-CLI-05) while they have policies or New Business cases. */
  remove(id: string): Promise<void>;
  /** Prospect → client (BR-CLI-02). */
  convert(id: string): Promise<void>;
  addNote(id: string, body: string): Promise<ClientNote>;
  removeNote(id: string, noteId: string): Promise<void>;
  addDependent(id: string, input: DependentInput): Promise<Dependent>;
  removeDependent(id: string, dependentId: string): Promise<void>;
  /** Stage A (all mock): records the file's metadata only; no bytes are stored. */
  addDocument(id: string, input: DocumentInput): Promise<ClientDocument>;
  removeDocument(id: string, documentId: string): Promise<void>;
  /** Adds a tag to many clients at once (bulk action). */
  bulkAddTag(ids: string[], tag: string): Promise<{ updated: number }>;
  /** All tags in use, for the filter dropdown. */
  tags(): Promise<string[]>;
}

export interface PoliciesApi {
  list(params?: PolicyListParams): Promise<Paginated<PolicyRow>>;
  /** Every row matching the filters (no pagination) — used by CSV export. */
  listAll(params?: Omit<PolicyListParams, 'page' | 'perPage'>): Promise<PolicyRow[]>;
  get(id: string): Promise<PolicyDetail>;
  /** Rejects with 422 on a duplicate policy number (BR-POL-02), invalid beneficiaries (BR-POL-07) or a prospect owner. */
  create(input: PolicyInput): Promise<{ id: string }>;
  /** Closed policies (surrendered, matured, cancelled, declined) cannot be edited. Status changes go through changeStatus. */
  update(id: string, input: PolicyInput): Promise<{ id: string }>;
  /**
   * Advisor-confirmed status change (BR-POL-03). Moving to Lapsed needs `confirmed: true` — the system never lapses a
   * policy by itself (BR-SAFE-01). Lapsed, Surrendered and Cancelled need a reason.
   */
  changeStatus(id: string, input: StatusChangeInput): Promise<{ status: PolicyStatus }>;
  /** Stage A (all mock): records the file's metadata only; no bytes are stored. */
  addDocument(id: string, input: PolicyDocumentInput): Promise<PolicyDocument>;
  removeDocument(id: string, documentId: string): Promise<void>;
  /** Clients who can own a policy (not prospects, not archived). */
  owners(): Promise<OwnerOption[]>;
  /**
   * Saves a Policy Information Report read from a PDF (after the advisor reviewed it): creates the client or uses the
   * chosen one, and creates the policy or updates it when the policy number already exists. All or nothing.
   */
  importReport(input: ImportReportInput): Promise<ImportReportResult>;
}

/** Daily PRULink Peso Fund prices (public), as listed on Pru Life UK's fund prices page. */
export interface FundPricesApi {
  /** Latest saved prices; the server refreshes them from the website when they are a few hours old. */
  overview(): Promise<FundPricesOverview>;
  /** "Update now". */
  refresh(): Promise<FundPricesOverview>;
}

export interface AppointmentsApi {
  create(input: Omit<Appointment, 'id'>): Promise<Appointment>;
}

export interface NotificationsApi {
  list(): Promise<Notification[]>;
  markRead(id: string): Promise<void>;
  markAllRead(): Promise<void>;
  dismiss(id: string): Promise<void>;
}

export interface PaymentsApi {
  list(params?: PaymentListParams): Promise<Paginated<PaymentRow>>;
  /** Every row matching the filters (no pagination) — used by CSV export. */
  listAll(params?: Omit<PaymentListParams, 'page' | 'perPage'>): Promise<PaymentRow[]>;
  summary(): Promise<PaymentSummary>;
  /** Records money received. New payments start unverified (shown as "Pending verification") until the advisor verifies them. */
  record(installmentId: string, input: RecordPaymentInput): Promise<Payment>;
  verify(installmentId: string, paymentId: string): Promise<void>;
  removePayment(installmentId: string, paymentId: string): Promise<void>;
}

/** Flag-only (BR-SAFE-01): nothing here ever changes a policy's status. */
export interface LapsesApi {
  list(params?: LapseListParams): Promise<LapseRow[]>;
  followUps(installmentId: string): Promise<LapseFollowUp[]>;
  addFollowUp(installmentId: string, input: FollowUpInput): Promise<LapseFollowUp>;
}

export interface CelebrationsApi {
  list(params?: CelebrationListParams): Promise<CelebrationRow[]>;
  /** Prepares a greeting draft awaiting approval. Idempotent per person and occasion (BR-DUP). */
  prepareGreeting(key: string): Promise<EmailDraft>;
}

export interface ReviewsApi {
  list(params?: { status?: ReviewStatus | 'all' | 'overdue'; q?: string }): Promise<ReviewRow[]>;
  create(input: { policyId: string; dueDate: string }): Promise<{ id: string }>;
  schedule(id: string, date: string): Promise<void>;
  complete(id: string, input: { outcome: string; notes?: string }): Promise<void>;
  skip(id: string, reason: string): Promise<void>;
  reopen(id: string): Promise<void>;
}

export interface DeliveriesApi {
  list(params?: { status?: DeliveryStatus | 'all'; q?: string }): Promise<DeliveryRow[]>;
  schedule(id: string, input: { date: string; method: DeliveryMethod }): Promise<void>;
  markDelivered(id: string, date: string): Promise<void>;
  /** Stage A (all mock): records the signed document's metadata only. */
  attachSigned(id: string, file: { name: string; sizeBytes: number; mimeType: string; content?: string }): Promise<void>;
}

export interface AfterSalesApi {
  list(params?: { status?: 'open' | 'done' | 'all' | 'overdue'; q?: string }): Promise<AfterSalesRow[]>;
  create(input: AfterSalesInput): Promise<{ id: string }>;
  complete(id: string, notes?: string): Promise<void>;
  reopen(id: string): Promise<void>;
  remove(id: string): Promise<void>;
}

export interface NewBusinessApi {
  list(params?: { stage?: NewBusinessStage | 'all'; q?: string }): Promise<NewBusinessRow[]>;
  create(input: NewBusinessInput): Promise<{ id: string }>;
  /** Approval needs every needed requirement received (a medical exam only when switched on); Issued needs Approved first. */
  setStage(id: string, stage: NewBusinessStage): Promise<void>;
  toggleRequirement(id: string, requirementId: string): Promise<void>;
  /** Switch the medical exam on (client not healthy / insurer asked) or off (healthy client: not needed). */
  setMedicalRequired(id: string, required: boolean): Promise<void>;
}

export interface PipelineApi {
  list(): Promise<OpportunityRow[]>;
  create(input: OpportunityInput): Promise<{ id: string }>;
  /** Closed Lost needs a reason. */
  move(id: string, stage: OpportunityStage, reason?: string): Promise<void>;
  remove(id: string): Promise<void>;
}

/** One message (+ optional picture) emailed to many clients, e.g. a fund value update or a holiday greeting. */
export interface ClientUpdatesApi {
  list(): Promise<ClientUpdate[]>;
  /** Creates or edits a draft. Nothing is sent. */
  save(input: ClientUpdateInput): Promise<ClientUpdate>;
  /** Sends a draft to its recipients. Requires `confirmed: true` (BR-SAFE-02). Stage A: simulated. */
  send(id: string, opts: { confirmed: boolean }): Promise<ClientUpdate>;
  /** Drafts only; sent updates are kept as history. */
  remove(id: string): Promise<void>;
}

export interface ReportsApi {
  overview(months: 3 | 6 | 12): Promise<ReportData>;
}

export interface SettingsApi {
  get(): Promise<AdvisorSettings>;
  updateProfile(profile: AdvisorSettings['profile']): Promise<void>;
  updateAutomation(automation: Omit<AdvisorSettings['automation'], 'requireApproval'>): Promise<void>;
  updateTarget(monthlyApeCents: number): Promise<void>;
  /** Estimated monthly charges per plan (fund value projection). */
  updatePlanCharges(rows: PlanCharge[]): Promise<void>;
  /** The pause switch and the last automation run. */
  automationStatus(): Promise<AutomationStatus>;
  /** "Run now": prepares today's drafts (pending approval) and tasks; running again creates nothing twice. */
  runAutomation(): Promise<AutomationRunSummary>;
  /** Global pause: nothing is prepared or sent while paused. */
  pauseAutomation(paused: boolean): Promise<void>;
  imports(): Promise<ImportJob[]>;
  /** Dry run: validates every row and flags duplicates. Writes nothing. */
  previewImport(rows: ImportRowInput[]): Promise<ImportPreview>;
  /** Creates only the valid, non-duplicate rows. Duplicates are skipped — existing clients are never overwritten. */
  runImport(fileName: string, rows: ImportRowInput[]): Promise<ImportJob>;
  backups(): Promise<BackupRecord[]>;
  /** Stage A: returns the data as JSON to download; no server copy is made. */
  createBackup(): Promise<{ record: BackupRecord; json: string }>;
  audit(): Promise<AuditEntry[]>;
  changePassword(input: { current: string; next: string }): Promise<void>;
}

export interface EmailApi {
  drafts(params?: DraftListParams): Promise<DraftRow[]>;
  /** Creates one pending-approval draft per recipient. Never sends (BR-SAFE-02). */
  compose(input: ComposeInput): Promise<DraftRow[]>;
  updateDraft(id: string, input: { subject: string; body: string }): Promise<void>;
  approve(id: string, opts?: { scheduledFor?: string }): Promise<void>;
  reject(id: string, reason?: string): Promise<void>;
  cancel(id: string): Promise<void>;
  /** Only approved drafts. Stage A is a simulation: nothing leaves this computer. */
  send(id: string): Promise<void>;
  templates(): Promise<EmailTemplate[]>;
  saveTemplate(input: TemplateInput): Promise<EmailTemplate>;
  removeTemplate(id: string): Promise<void>;
  /**
   * Prepares a premium-reminder **draft** for the advisor to review. It never sends anything:
   * the draft starts as `pending_approval` (BR-SAFE-02, BR-EML-01).
   */
  prepareReminderDraft(installmentId: string): Promise<EmailDraft>;
  /** Clients' replies to emails sent from AdvisorDesk (newest first), the unread count and the mailbox check status. */
  replies(params?: { status?: 'all' | 'unread'; q?: string }): Promise<RepliesResult>;
  markReplyRead(id: string): Promise<void>;
  /** Answer a client's reply in the same thread: send now, or save as a draft for approval. */
  answerReply(id: string, input: ReplyInput): Promise<{ id: string; status: string }>;
  /** Look for new replies now (it also happens every 5 minutes). */
  /** minSeconds: skip when the mailbox was checked less than this many seconds ago (used by the live check). */
  checkReplies(opts?: { minSeconds?: number }): Promise<{ saved: number; error?: string | null; mailbox: MailboxStatus }>;
  /** A client's emails and replies, grouped by conversation (newest first). */
  conversations(clientId: string): Promise<ConversationThread[]>;
  markConversationsRead(clientId: string): Promise<void>;
  /** Messages page: every conversation in which a client wrote (replies and emails they started), newest first. */
  messages(params?: { status?: 'all' | 'unread'; q?: string }): Promise<MessagesResult>;
  messageThread(key: string): Promise<MessageThread>;
  markThreadRead(key: string): Promise<void>;
  /** Link that opens a client's attachment straight from the mailbox (not stored); none in demo mode. */
  attachmentUrl(replyId: string, index: number): string | undefined;
  /** Keep a copy of a client's attachment in their documents (PDF, JPG, PNG or DOCX up to 5 MB). */
  saveAttachment(replyId: string, index: number, category: DocumentCategory): Promise<ClientDocument>;
}

export interface Api {
  auth: AuthApi;
  search: SearchApi;
  system: SystemApi;
  dashboard: DashboardApi;
  tasks: TasksApi;
  clients: ClientsApi;
  policies: PoliciesApi;
  payments: PaymentsApi;
  lapses: LapsesApi;
  celebrations: CelebrationsApi;
  reviews: ReviewsApi;
  deliveries: DeliveriesApi;
  afterSales: AfterSalesApi;
  newBusiness: NewBusinessApi;
  pipeline: PipelineApi;
  clientUpdates: ClientUpdatesApi;
  reports: ReportsApi;
  settings: SettingsApi;
  appointments: AppointmentsApi;
  fundPrices: FundPricesApi;
  notifications: NotificationsApi;
  email: EmailApi;
}
