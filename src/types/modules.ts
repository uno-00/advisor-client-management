// Domain types for the modules that follow Policies. Dates are `YYYY-MM-DD` (Asia/Manila); timestamps are ISO UTC;
// money is integer centavos.
import type { ProductType } from '@/types/domain';

/* ---- Policy Review ---- */
export type ReviewStatus = 'to_schedule' | 'scheduled' | 'completed' | 'skipped';
export interface PolicyReview {
  id: string;
  policyId: string;
  clientId: string;
  /** Target date, normally the policy anniversary. */
  dueDate: string;
  status: ReviewStatus;
  scheduledDate?: string;
  completedDate?: string;
  outcome?: string;
  notes?: string;
}

/* ---- Policy Delivery ---- */
export type DeliveryStatus = 'for_delivery' | 'scheduled' | 'delivered' | 'signed_returned';
export type DeliveryMethod = 'in_person' | 'courier' | 'email';
export interface PolicyDelivery {
  id: string;
  policyId: string;
  clientId: string;
  status: DeliveryStatus;
  method: DeliveryMethod;
  scheduledDate?: string;
  deliveredDate?: string;
  signedDocumentName?: string;
  /** Opens the stored signed form (only when the file itself was saved). */
  signedDocumentUrl?: string;
  notes?: string;
}

/* ---- After Sales ---- */
export type AfterSalesType = 'welcome_call' | 'thank_you' | 'check_in' | 'service_request' | 'customer_info_update' | 'claim_assistance';
export interface AfterSalesRecord {
  id: string;
  clientId: string;
  policyId?: string;
  type: AfterSalesType;
  status: 'open' | 'done';
  dueDate: string;
  completedDate?: string;
  notes?: string;
}

/* ---- New Business ---- */
export type NewBusinessStage = 'submitted' | 'requirements' | 'underwriting' | 'approved' | 'issued' | 'declined';
export type RequirementKey = 'application' | 'valid_id' | 'medical' | 'initial_premium';
export interface NewBusinessRequirement {
  id: string;
  key: RequirementKey;
  label: string;
  /** False when the item doesn't apply to this client (e.g. no medical exam for a healthy client). */
  required: boolean;
  received: boolean;
}
export interface NewBusinessCase {
  id: string;
  clientId: string;
  productName: string;
  productType: ProductType;
  /** Annualized premium, centavos. */
  apeCents: number;
  stage: NewBusinessStage;
  submittedDate: string;
  requirements: NewBusinessRequirement[];
  notes?: string;
}

/* ---- Anticipated Lapses: follow-up history (flag-only; never changes the policy, BR-SAFE-01) ---- */
export type FollowUpChannel = 'call' | 'sms' | 'email' | 'visit';
export interface LapseFollowUp {
  id: string;
  installmentId: string;
  policyId: string;
  clientId: string;
  at: string;
  channel: FollowUpChannel;
  note: string;
  promisedDate?: string;
}

/* ---- Email Center ---- */
export type TemplateCategory = 'birthday' | 'anniversary' | 'premium_reminder' | 'policy_review' | 'delivery' | 'after_sales' | 'general';
export interface EmailTemplate {
  id: string;
  name: string;
  category: TemplateCategory;
  subject: string;
  /** Supports {{first_name}}, {{policy_number}}, {{due_date}}, {{amount}}, {{advisor_name}}. */
  body: string;
}

/* ---- Settings, import/export, backup, audit ---- */
export interface ReminderRule {
  enabled: boolean;
  /** Days relative to the event (positive = before). */
  days: number[];
}
export interface AdvisorSettings {
  profile: { name: string; email: string; phone: string; agency: string; licenseNo?: string };
  automation: {
    birthdays: ReminderRule;
    anniversaries: ReminderRule;
    premiumReminders: ReminderRule;
    policyReviews: ReminderRule;
    /** Days past due before a policy shows as an Anticipated Lapse (confirmed: 5). */
    lapseThresholdDays: number;
    /** Always true: no email is sent without the advisor's approval (BR-SAFE-02). Shown, not editable. */
    requireApproval: true;
  };
  targets: { monthlyApeCents: number };
  /** Estimated monthly charges per plan for the fund value projection (until a client has two reports). */
  planCharges?: PlanCharge[];
}

/** "pct_premium": % of the annual premium a year; "monthly_amount": centavos a month. */
export interface PlanCharge {
  plan: string;
  type: 'none' | 'pct_premium' | 'monthly_amount';
  value: number;
}

export type ImportStatus = 'completed' | 'completed_with_errors' | 'failed';
export interface ImportJob {
  id: string;
  fileName: string;
  kind: 'clients' | 'policies';
  status: ImportStatus;
  total: number;
  created: number;
  updated: number;
  skipped: number;
  errors: number;
  at: string;
}

/** Settings → Automation: the pause switch and what the last run did. */
export interface AutomationRunSummary {
  ranAt: string;
  paused: boolean;
  drafts: number;
  tasks: number;
  sent: number;
  cancelled: number;
  skipped: number;
  notes: string[];
}

export interface AutomationStatus {
  paused: boolean;
  lastRun: AutomationRunSummary | null;
}

export interface BackupRecord {
  id: string;
  at: string;
  kind: 'manual' | 'scheduled';
  sizeBytes: number;
}

export interface AuditEntry {
  id: string;
  at: string;
  action: string;
  target: string;
}

/* =====================================================================================================
 * API shapes (rows are enriched with names so screens never join data themselves)
 * ===================================================================================================== */
import type { Payment, PaymentMethod, PremiumStatus, EmailDraft, Opportunity, OpportunityStage, ClientStatus, PolicyStatus } from '@/types/domain';
import type { Task, TaskCategory, TaskPriority } from '@/types';
import type { Paginated } from '@/types/clients';

/* ---- Premium Payments ---- */
export type PaymentFilterStatus = PremiumStatus | 'all' | 'overdue';
export interface PaymentListParams {
  q?: string;
  /** `overdue` includes partially paid installments that are past due. */
  status?: PaymentFilterStatus;
  sort?: 'dueDate' | 'owner' | 'amount' | 'status';
  dir?: 'asc' | 'desc';
  page?: number;
  perPage?: number;
}
export interface PaymentRow {
  installmentId: string;
  policyId: string;
  policyNumber: string;
  ownerId: string;
  ownerName: string;
  installmentNo: number;
  dueDate: string;
  amountCents: number;
  paidCents: number;
  balanceCents: number;
  status: PremiumStatus;
  overdue: boolean;
  daysOverdue: number;
  payments: Payment[];
}
export interface PaymentSummary {
  dueThisMonthCents: number;
  collectedThisMonthCents: number;
  overdueCents: number;
  overdueCount: number;
  counts: Record<PremiumStatus, number>;
}
export interface RecordPaymentInput {
  amountCents: number;
  date: string;
  method: PaymentMethod;
  reference?: string;
  /** The receipt's details, plus the file itself (`content`) when saving to the real backend. */
  receipt?: { name: string; sizeBytes: number; mimeType: string; content?: string };
}

/* ---- Birthdays & Anniversaries ---- */
export type CelebrationKind = 'birthday' | 'anniversary';
export interface CelebrationListParams {
  type?: CelebrationKind | 'all';
  /** Days ahead to include (0 = today). */
  withinDays?: number;
  /** 1–12, shows that whole month (next occurrence) instead of `withinDays`. */
  month?: number;
  q?: string;
}
export interface CelebrationRow {
  /** Stable key, also the draft idempotency key base: `kind:clientId|policyId:date`. */
  key: string;
  kind: CelebrationKind;
  date: string;
  daysUntil: number;
  clientId: string;
  clientName: string;
  email: string;
  policyId?: string;
  policyNumber?: string;
  productName?: string;
  /** Turning age, or years of the policy. */
  years: number;
  draftId?: string;
  draftStatus?: EmailDraft['status'];
}

/* ---- Anticipated Lapses ---- */
export type LapseRisk = 'anticipated' | 'critical';
export interface LapseListParams {
  q?: string;
  risk?: LapseRisk | 'all';
}
export interface LapseRow {
  policyId: string;
  policyNumber: string;
  productName: string;
  ownerId: string;
  ownerName: string;
  ownerPhone: string;
  /** Oldest unpaid installment. */
  installmentId: string;
  dueDate: string;
  daysOverdue: number;
  balanceCents: number;
  overdueCount: number;
  risk: LapseRisk;
  lastFollowUp?: LapseFollowUp;
  promisedDate?: string;
  pendingDraftId?: string;
}
export interface FollowUpInput {
  channel: FollowUpChannel;
  note: string;
  promisedDate?: string;
}

/* ---- Servicing ---- */
export interface ReviewRow extends PolicyReview {
  clientName: string;
  policyNumber: string;
  productName: string;
  overdue: boolean;
}
export interface DeliveryRow extends PolicyDelivery {
  clientName: string;
  policyNumber: string;
  productName: string;
}
export interface AfterSalesRow extends AfterSalesRecord {
  clientName: string;
  policyNumber?: string;
  overdue: boolean;
}
export interface AfterSalesInput {
  clientId: string;
  policyId?: string;
  type: AfterSalesType;
  dueDate: string;
  notes?: string;
}

/* ---- Sales ---- */
export interface NewBusinessRow extends NewBusinessCase {
  clientName: string;
  clientStatus: ClientStatus;
  /** Needed requirements received / needed requirements in total. */
  receivedCount: number;
  neededCount: number;
  daysOpen: number;
}
export interface NewBusinessInput {
  clientId: string;
  productName: string;
  productType: ProductType;
  apeCents: number;
  notes?: string;
  /** Client has a health condition, or the insurer asked for one. Default: not needed. */
  medicalExamRequired?: boolean;
}
export interface OpportunityRow extends Opportunity {
  clientName: string;
}
export interface OpportunityInput {
  clientId: string;
  title: string;
  expectedPremiumCents: number;
  stage: OpportunityStage;
}

/* ---- Tasks ---- */
export interface TaskListParams {
  status?: 'pending' | 'completed' | 'all';
  q?: string;
  category?: TaskCategory | 'all';
  priority?: TaskPriority | 'all';
}
export type { Task };

/* ---- Email Center ---- */
export interface DraftRow extends EmailDraft {
  clientName: string;
}
export interface DraftListParams {
  status?: EmailDraft['status'] | 'all';
  q?: string;
}
export interface ComposeInput {
  clientIds: string[];
  subject: string;
  body: string;
  templateId?: string;
  kind?: TemplateCategory;
  scheduledFor?: string;
}
export interface TemplateInput {
  id?: string;
  name: string;
  category: TemplateCategory;
  subject: string;
  body: string;
}

/* ---- Reports ---- */
export interface ReportRange {
  /** Number of whole months ending with the current month. */
  months: 3 | 6 | 12;
}
export interface ReportData {
  range: { from: string; to: string };
  kpis: {
    apeIssuedCents: number;
    newPolicies: number;
    newClients: number;
    /** 0–100, verified collections ÷ due in the range (whole-installment basis). */
    collectionRate: number;
    overdueCents: number;
    lapsedPolicies: number;
    /** Closed won ÷ (won + lost), 0–100. */
    winRate: number;
    tasksCompleted: number;
  };
  salesByMonth: { month: string; apeCents: number; targetCents: number }[];
  collectionsByMonth: { month: string; dueCents: number; collectedCents: number }[];
  policiesByStatus: { status: PolicyStatus; label: string; count: number }[];
  pipelineByStage: { stage: OpportunityStage; label: string; count: number; valueCents: number }[];
  topProducts: { name: string; count: number; apeCents: number }[];
}

/* ---- Settings ---- */
export interface ImportRowInput {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  birthDate: string;
  status: ClientStatus;
}
export interface ImportPreviewRow {
  row: number;
  outcome: 'create' | 'duplicate' | 'error';
  name: string;
  messages: string[];
}
export interface ImportPreview {
  total: number;
  create: number;
  duplicate: number;
  error: number;
  rows: ImportPreviewRow[];
}
export type { Paginated };

/* ---- Client updates (one message + optional picture, emailed to many clients at once) ---- */
export type UpdateAudience = 'clients' | 'prospects' | 'everyone';
export interface UpdateImage {
  name: string;
  sizeBytes: number;
  mimeType: string;
  /** Stage A (all mock): a data URL kept in memory so the preview shows. Stage B: a stored file URL. */
  url: string;
}
export interface ClientUpdate {
  id: string;
  subject: string;
  /** Supports {{first_name}} and {{advisor_name}}. */
  body: string;
  image?: UpdateImage;
  recipientIds: string[];
  status: 'draft' | 'sent';
  createdAt: string;
  sentAt?: string;
}
export interface ClientUpdateInput {
  id?: string;
  subject: string;
  body: string;
  image?: UpdateImage;
  recipientIds: string[];
}

// ---- Email conversations (clients' replies to emails sent from AdvisorDesk) ----

/** A client's reply, read from the advisor's mailbox (read-only). */
export interface EmailReplyRow {
  id: string;
  clientId?: string;
  clientName?: string;
  fromEmail: string;
  fromName?: string;
  subject: string;
  /** What the client wrote (the quoted earlier email removed). */
  body: string;
  /** The whole message, with the quoted part, when it had one. */
  fullBody?: string;
  /** Attachment names only; files are not downloaded. */
  attachments?: string[];
  receivedAt: string;
  read: boolean;
  emailId?: string;
  threadKey?: string;
}

export interface MailboxStatus {
  /** An email account is set up for sending and reading replies. */
  configured: boolean;
  checkedAt?: string;
  error?: string;
  /** Watching has started (only mail arriving after that is read). */
  started?: boolean;
}

export interface RepliesResult {
  rows: EmailReplyRow[];
  unread: number;
  mailbox: MailboxStatus;
}

export interface ConversationItem {
  id: string;
  direction: 'out' | 'in';
  subject: string;
  body: string;
  fullBody?: string;
  at: string;
  /** Outgoing: the email's status. */
  status?: 'pending_approval' | 'approved' | 'sent' | 'rejected' | 'cancelled';
  scheduledFor?: string;
  emailId?: string;
  /** Incoming. */
  replyId?: string;
  read?: boolean;
  fromName?: string;
  attachments?: string[];
}

export interface ConversationThread {
  key: string;
  subject: string;
  lastAt: string;
  unread: number;
  /** The client's latest reply in this thread — what "Reply" answers. */
  replyToId?: string;
  items: ConversationItem[];
}

export interface ReplyInput {
  body: string;
  subject?: string;
  /** send: write and send now (your own Send is the approval). draft: save for approval. */
  mode: 'send' | 'draft';
  scheduledFor?: string;
}

// ---- Messages page (every conversation in which a client wrote) ----

export interface MessageThreadRow {
  key: string;
  clientId?: string;
  clientName: string;
  clientEmail?: string;
  subject: string;
  lastAt: string;
  unread: number;
  preview: string;
  /** Who wrote the latest message. */
  lastFrom: 'you' | 'client';
}

export interface MessagesResult {
  rows: MessageThreadRow[];
  unread: number;
  mailbox: MailboxStatus;
}

export interface MessageThread extends ConversationThread {
  client: { id?: string; name: string; firstName?: string; email?: string };
}

// ---- Calendar (everything with a date) ----

export type CalendarKind = 'appointment' | 'task' | 'premium' | 'birthday' | 'anniversary' | 'review' | 'delivery' | 'after_sales';

export interface CalendarEvent {
  id: string;
  kind: CalendarKind;
  /** yyyy-mm-dd (Philippine time) */
  date: string;
  /** HH:mm, when it has one */
  time?: string;
  title: string;
  detail?: string;
  clientName?: string;
  /** Where to open it */
  href: string;
  /** A completed task */
  done?: boolean;
  /** Past its date and still not done or paid */
  overdue?: boolean;
}
