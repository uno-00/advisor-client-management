import type { Insured, Policy, PolicyBeneficiary, PolicyStatus, PaymentMethod, PaymentMode, PremiumStatus, ProductType, ClientStatus, PolicyDocumentCategory, DependentRelationship, BeneficiaryDesignation, PlanCurrency, PremiumPayingStatus, FundProjection } from '@/types/domain';

export type PolicySortKey = 'policyNumber' | 'owner' | 'product' | 'status' | 'premium' | 'issueDate' | 'nextDue';

export interface PolicyListParams {
  q?: string;
  status?: PolicyStatus | 'all';
  productType?: ProductType | 'all';
  mode?: PaymentMode | 'all';
  ownerId?: string;
  /** Only policies with an overdue balance. */
  overdueOnly?: boolean;
  sort?: PolicySortKey;
  dir?: 'asc' | 'desc';
  page?: number;
  perPage?: number;
}

export interface PolicyRow {
  id: string;
  policyNumber: string;
  ownerId: string;
  ownerName: string;
  productName: string;
  productType: ProductType;
  status: PolicyStatus;
  mode: PaymentMode;
  paymentMethod: PaymentMethod;
  premiumCents: number;
  /** Annualized premium, centavos. */
  annualPremiumCents: number;
  issueDate: string;
  /** Earliest unpaid installment of an active policy. */
  nextDueDate?: string;
  overdueCount: number;
}

export interface PolicyInstallmentRow {
  id: string;
  installmentNo: number;
  dueDate: string;
  amountCents: number;
  paidCents: number;
  balanceCents: number;
  status: PremiumStatus;
  overdue: boolean;
  daysOverdue: number;
}

export interface PolicyDetail extends Policy {
  ownerName: string;
  ownerStatus: ClientStatus;
  ownerPhone: string;
  ownerEmail: string;
  annualPremiumCents: number;
  nextAnniversary?: string;
  /** Whole years since issue. */
  yearsSinceIssue: number;
  overdueCents: number;
  /** Most recent installments first. */
  installments: PolicyInstallmentRow[];
  /** Statuses this policy may move to now (BR-POL-03). */
  allowedStatuses: PolicyStatus[];
  editable: boolean;
  /** Sum of the fund values (0 when no funds are recorded). */
  fundValueCents?: number;
  /** Sum at today's prices, when every fund has a PRULink Peso price. */
  currentFundValueCents?: number | null;
  /** PRULink Assurance Account Plus (and other plans with a known allocation schedule). */
  fundProjection?: FundProjection | null;
}

export interface BeneficiaryInput {
  name: string;
  relationship: DependentRelationship;
  birthDate?: string;
  percent: number;
  designation?: BeneficiaryDesignation;
  irrevocable?: boolean;
}

export interface RiderInput {
  code?: string;
  description: string;
  sumAssuredCents?: number;
  contractStatus: PolicyStatus;
  premiumStatus: PremiumPayingStatus;
}

export interface FundInput {
  fundName: string;
  unitBalance?: number;
  unitPrice?: number;
  priceDate?: string;
  /** The insurer's figure; when left out the server uses units × unit price. */
  fundValueCents?: number;
}

export interface PolicyInput {
  ownerId: string;
  policyNumber: string;
  productName: string;
  productType: ProductType;
  /** Used on create only; later changes go through `changeStatus`. */
  status: Extract<PolicyStatus, 'pending' | 'in_force'>;
  issueDate: string;
  premiumCents: number;
  mode: PaymentMode;
  paymentMethod: PaymentMethod;
  sumAssuredCents?: number;
  insured: Insured;
  beneficiaries: BeneficiaryInput[];
  // ---- From the insurer's Policy Information Report (all optional) ----
  planCode?: string;
  effectiveDate?: string;
  branchName?: string;
  currency?: PlanCurrency;
  premiumStatus?: PremiumPayingStatus;
  nonForfeitureStatus?: string;
  dividendOption?: string;
  accumulatedDividendCents?: number;
  netCashValueCents?: number;
  paidToDate?: string;
  singlePremiumCents?: number;
  valuesAsOf?: string;
  riders?: RiderInput[];
  funds?: FundInput[];
}

/** "Import from PDF": what the advisor confirmed in the preview of a Policy Information Report. */
export interface ImportReportClient {
  firstName: string;
  middleName?: string;
  lastName: string;
  birthDate?: string;
  phone?: string;
  email?: string;
  /** Single line as printed on the report. */
  address?: string;
  mailingAddress?: string;
}

export interface ImportReportInput {
  /** An existing client to attach the policy to; otherwise `client` is created. */
  clientId?: string;
  client?: ImportReportClient;
  /** Policy Delivery: an older policy was usually delivered already. Default: for delivery. */
  delivery?: 'delivered' | 'for_delivery';
  /** `ownerId` is set by the server. Any contract status from the insurer's report is accepted. */
  policy: Omit<PolicyInput, 'ownerId' | 'status'> & { status: PolicyStatus };
}

export interface ImportReportResult {
  policyId: string;
  clientId: string;
  policyCreated: boolean;
  clientCreated: boolean;
}

export interface StatusChangeInput {
  status: PolicyStatus;
  /** Required for Lapsed, Surrendered and Cancelled (BR-POL-03). */
  reason?: string;
  /** The advisor explicitly confirmed (required for Lapsed — nothing is ever lapsed automatically, BR-SAFE-01). */
  confirmed?: boolean;
}

export interface PolicyDocumentInput {
  name: string;
  category: PolicyDocumentCategory;
  sizeBytes: number;
  mimeType: string;
  /** The file itself (data URL); stored privately by the real backend. */
  content?: string;
}

export interface OwnerOption {
  id: string;
  name: string;
  status: ClientStatus;
}

export type { PolicyBeneficiary };
