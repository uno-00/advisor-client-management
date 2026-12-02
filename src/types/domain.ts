// Domain view-models (camelCase). Mapped from the API's snake_case in services/mappers when Stage B lands.
// Money is integer centavos; business dates are `YYYY-MM-DD` strings in Asia/Manila (ADR-05).

/** Billing frequency. `single`: Single Pay Premium, paid once at issue (no premium schedule). */
export type PaymentMode = 'monthly' | 'quarterly' | 'semi_annual' | 'annual' | 'single';
export type PaymentMethod = 'credit_card' | 'auto_debit' | 'bank_transfer' | 'over_the_counter' | 'gcash' | 'token_payment' | 'other';

/** Premium status as shown on the insurer's report (separate from the contract status). */
export type PremiumPayingStatus = 'premium_paying' | 'fully_paid' | 'premium_holiday' | 'waived';
export type PlanCurrency = 'PHP' | 'USD';
/** Primary beneficiaries receive first; secondary (contingent) ones only if no primary survives. */
export type BeneficiaryDesignation = 'primary' | 'secondary';

/** The five premium payment statuses requested in the spec; derived by lib/premiums.ts. */
export type PremiumStatus = 'paid' | 'pending_verification' | 'partial' | 'overdue' | 'not_yet_due';

export type ClientStatus = 'prospect' | 'active' | 'orphaned' | 'inactive';

export type Sex = 'male' | 'female' | 'other';
export type CivilStatus = 'single' | 'married' | 'widowed' | 'separated' | 'other';
export type IncomeBand = 'below_20k' | '20k_50k' | '50k_100k' | '100k_250k' | 'above_250k';
export type DependentRelationship = 'spouse' | 'child' | 'parent' | 'sibling' | 'other';
export type DocumentCategory = 'id' | 'application' | 'medical' | 'financial' | 'other';

export interface Address {
  line1?: string;
  city?: string;
  province?: string;
  zip?: string;
}

/** A family member / beneficiary. Beneficiary percentages are advisor-recorded, not verified against the insurer. */
export interface Dependent {
  id: string;
  name: string;
  relationship: DependentRelationship;
  birthDate?: string;
  isBeneficiary: boolean;
  /** 0–100; only meaningful when isBeneficiary. */
  percent: number;
}

/** An uploaded file. The real backend stores the file privately (`fileUrl` opens it); demo mode keeps only these details. */
export interface ClientDocument {
  id: string;
  name: string;
  category: DocumentCategory;
  sizeBytes: number;
  mimeType: string;
  uploadedAt: string;
  fileUrl?: string;
}

export interface ClientNote {
  id: string;
  body: string;
  createdAt: string;
}

export interface Client {
  id: string;
  firstName: string;
  middleName?: string;
  lastName: string;
  suffix?: string;
  sex?: Sex;
  civilStatus?: CivilStatus;
  email: string;
  phone: string;
  birthDate: string;
  address?: Address;
  /** Mailing address when it differs from the residence address. */
  mailingAddress?: Address;
  occupation?: string;
  employer?: string;
  /** Sensitive and optional (NFR-PRV-01). */
  incomeBand?: IncomeBand;
  status: ClientStatus;
  source?: string;
  tags: string[];
  /** Date the person became a client (set on conversion, BR-CLI-02). */
  clientSince: string;
  lastContactedAt?: string;
  dependents: Dependent[];
  documents: ClientDocument[];
  notes: ClientNote[];
  /** Soft delete (ADR-08). Archived clients are excluded from lists, KPIs and automation. */
  archivedAt?: string;
}

export type PolicyStatus = 'pending' | 'in_force' | 'lapsed' | 'reinstated' | 'surrendered' | 'matured' | 'cancelled' | 'declined';
export type ProductType = 'life' | 'health' | 'investment_linked' | 'education' | 'other';

/** Who is insured. 'self' = the policy owner. */
export type InsuredRelationship = 'self' | DependentRelationship;

export interface Insured {
  name: string;
  relationship: InsuredRelationship;
  birthDate?: string;
}

/** Primary beneficiaries named on the policy. Percentages must total exactly 100 (BR-POL-07). */
export interface PolicyBeneficiary {
  id: string;
  name: string;
  relationship: DependentRelationship;
  birthDate?: string;
  percent: number;
  /** Default primary. Primary shares total 100%; secondary shares, when any, also total 100%. */
  designation?: BeneficiaryDesignation;
  /** Irrevocable: the owner needs the beneficiary's consent to change it. Default revocable. */
  irrevocable?: boolean;
}

/** A rider on the policy (plan details of the insurer's report); the base plan is the policy itself. */
export interface PolicyRider {
  id: string;
  code?: string;
  description: string;
  sumAssuredCents?: number;
  contractStatus: PolicyStatus;
  premiumStatus: PremiumPayingStatus;
}

/** One fund of an investment-linked policy, as of its price date. */
export interface PolicyFund {
  id: string;
  fundName: string;
  unitBalance?: number;
  unitPrice?: number;
  priceDate?: string;
  fundValueCents: number;
  /** At today's price (PRULink Peso Funds): the latest unit price published by Pru Life UK, its date and change. */
  latestUnitPrice?: number;
  latestPriceDate?: string;
  dailyChangePct?: number;
  /** Units today: the report's units plus those bought by premiums paid since (plans with a known allocation schedule). */
  currentUnits?: number;
  /** Units bought by premiums paid since the report. */
  addedUnits?: number;
  /** Share of each new premium invested in this fund (= its share of the report's fund value), in %. */
  weightPct?: number;
  /** Units today × latestUnitPrice. */
  currentValueCents?: number;
}

/** Automatic fund value projection of a plan whose Regular Premium Allocation Schedule is known. */
export interface FundProjection {
  plan: string;
  /** Premium paying term in years (Elite 5 → 5); null = premiums continue. */
  payYears?: number | null;
  schedule: { fromYear: number; toYear: number | null; pct: number }[];
  policyYear: number;
  allocationPct: number;
  paymentsSinceReport: number;
  fundSplit: { fundName: string; pct: number }[];
  annualPremiumCents: number;
  startValueCents: number;
  /** Monthly charges deducted: from the client's two reports, the plan estimate in Settings, or none. */
  charges?: {
    monthlyCents: number;
    source: 'reports' | 'contract' | 'plan' | 'none';
    from?: string;
    to?: string;
    sinceReportCents?: number;
    /** source "contract": insurance charge on the sum assured + policy fee. */
    insuranceCents?: number;
    policyFeeCents?: number;
    insurancePer1000?: number;
    sumAssuredMissing?: boolean;
    /** Lower policy fee after the premium paying period (e.g. Elite Protector 10: ₱16.67). */
    afterTermPolicyFeeCents?: number;
    afterTermMonthlyCents?: number;
  };
  /** Annual Management Charge of the funds (weighted by the fund split), from the plan's contract. */
  amcPct?: number | null;
  amcMissing?: string[];
  rates: number[];
  rows: { yearsFromNow: number; date: string; policyYear: number; age: number | null; premiumsPaidCents: number; values: Record<string, number> }[];
}

/** One PRULink Peso Fund row of the Daily Unit Prices table (Pru Life UK's public fund prices page). */
export interface FundPriceRow {
  fundName: string;
  /** Price on the earlier of the two dates (dates[0]). */
  previousPrice?: number | null;
  /** Price on the latest date (dates[1]). */
  latestPrice: number;
  dailyChangePct?: number | null;
}

export interface FundPricesOverview {
  /** The two price dates shown, oldest first (yyyy-mm-dd). */
  dates: string[];
  /** Conservative / Moderate / Aggressive, in the website's order. */
  groups: { riskClass: string; funds: FundPriceRow[] }[];
  /** Last time the website was checked (ISO). */
  checkedAt?: string | null;
  ok: boolean;
  message?: string | null;
  sourceUrl: string;
}

export type PolicyDocumentCategory = 'contract' | 'application' | 'illustration' | 'receipt' | 'signed_acknowledgement' | 'other';

/** An uploaded policy file; `fileUrl` opens it when the file itself is stored (real backend). */
export interface PolicyDocument {
  id: string;
  name: string;
  category: PolicyDocumentCategory;
  sizeBytes: number;
  mimeType: string;
  uploadedAt: string;
  fileUrl?: string;
}

export type PolicyHistoryKind = 'created' | 'status' | 'edited' | 'document';

export interface PolicyHistoryEntry {
  id: string;
  at: string;
  kind: PolicyHistoryKind;
  message: string;
  reason?: string;
}

export interface Policy {
  id: string;
  policyNumber: string;
  ownerId: string;
  productName: string;
  productType: ProductType;
  status: PolicyStatus;
  /** Issue / start date. The policy anniversary is its month and day (BR-POL-06). */
  issueDate: string;
  /** Premium per installment (per payment mode), in centavos. */
  premiumCents: number;
  mode: PaymentMode;
  paymentMethod: PaymentMethod;
  insured: Insured;
  sumAssuredCents?: number;
  beneficiaries: PolicyBeneficiary[];
  // ---- From the insurer's Policy Information Report (all optional) ----
  planCode?: string;
  /** Policy effective date; the issue date above is the first issue date. */
  effectiveDate?: string;
  branchName?: string;
  currency?: PlanCurrency;
  premiumStatus?: PremiumPayingStatus;
  nonForfeitureStatus?: string;
  dividendOption?: string;
  accumulatedDividendCents?: number;
  netCashValueCents?: number;
  /** Premiums are paid up to this date, per the insurer. */
  paidToDate?: string;
  singlePremiumCents?: number;
  /** Date the report's values (cash value, funds) were taken. */
  valuesAsOf?: string;
  riders?: PolicyRider[];
  funds?: PolicyFund[];
  documents: PolicyDocument[];
  /** Newest first. */
  history: PolicyHistoryEntry[];
}

export interface Payment {
  id: string;
  date: string;
  amountCents: number;
  method: PaymentMethod;
  reference?: string;
  /** Advisor has checked the payment against the receipt / statement. Unverified payments show as "Pending verification". */
  verified: boolean;
  receiptName?: string;
  /** Opens the stored receipt (real backend). */
  receiptUrl?: string;
}

export interface Installment {
  id: string;
  policyId: string;
  ownerId: string;
  installmentNo: number;
  dueDate: string;
  amountCents: number;
  payments: Payment[];
  waived?: boolean;
}

export type OpportunityStage = 'lead' | 'initial_contact' | 'needs_analysis' | 'presentation' | 'follow_up' | 'application' | 'closed_won' | 'closed_lost';

export interface Opportunity {
  id: string;
  clientId: string;
  title: string;
  stage: OpportunityStage;
  /** Expected annualized premium, centavos. */
  expectedPremiumCents: number;
  probability: number;
  updatedAt: string;
  lostReason?: string;
}

export interface Appointment {
  id: string;
  /** Delivery is kept for older appointments (policy delivery is followed up in After Sales). */
  type: AppointmentType;
  clientName: string;
  /** Set when the name matches one of the advisor's clients. */
  clientId?: string;
  title: string;
  date: string;
  /** HH:mm, when it has one */
  time?: string;
  detail?: string;
  /** What happened (Appointments/Meetings/Consultation). Default: scheduled. */
  status?: AppointmentStatus;
  /** Closed: done, cancelled or no-show. Appointments show in Tasks & Follow-ups next to the tasks. */
  completed?: boolean;
}

export type AppointmentType = 'Meeting' | 'Consultation' | 'Policy Review' | 'Delivery';
export type AppointmentStatus = 'scheduled' | 'done' | 'rescheduled' | 'cancelled' | 'no_show';

/** An email prepared for the advisor to review. Nothing is sent from here (BR-SAFE-02). */
export interface EmailDraft {
  id: string;
  clientId: string;
  to: string;
  subject: string;
  status: 'pending_approval' | 'approved' | 'rejected' | 'cancelled' | 'sent';
  source: 'manual' | 'automation' | 'dashboard';
  relatedInstallmentId?: string;
  createdAt: string;
  /** Kind of message, matching an email template category. */
  kind?: 'birthday' | 'anniversary' | 'premium_reminder' | 'policy_review' | 'delivery' | 'after_sales' | 'general';
  body?: string;
  templateId?: string;
  /** Approved drafts may be scheduled; sending only ever happens after approval (BR-SAFE-02). */
  scheduledFor?: string;
  sentAt?: string;
  /** Idempotency key for automated/greeting drafts, e.g. `birthday:c_001:2026-12-03` (BR-DUP). */
  relatedKey?: string;
  rejectedReason?: string;
}
