import type { Activity, Task } from '@/types';
import type { Address, Client, ClientStatus, CivilStatus, DependentRelationship, DocumentCategory, IncomeBand, PaymentMode, PolicyStatus, ProductType, Sex } from '@/types/domain';

export interface Paginated<T> {
  data: T[];
  meta: { page: number; perPage: number; total: number; lastPage: number };
}

export type ClientSortKey = 'name' | 'status' | 'policies' | 'premium' | 'birthday' | 'since' | 'contacted';
export type HasPolicyFilter = 'all' | 'yes' | 'no';

export interface ClientListParams {
  q?: string;
  status?: ClientStatus | 'all';
  tag?: string;
  hasPolicy?: HasPolicyFilter;
  /** 1–12 */
  birthMonth?: number;
  /** Issue year: clients whose first policy was issued in this year (prospects are excluded). */
  sinceYear?: number;
  showArchived?: boolean;
  sort?: ClientSortKey;
  dir?: 'asc' | 'desc';
  page?: number;
  perPage?: number;
}

/** One row of the client list. Derived fields (policy counts, premium, next birthday) come from the API. */
export interface ClientRow {
  id: string;
  fullName: string;
  status: ClientStatus;
  phone: string;
  email: string;
  occupation?: string;
  tags: string[];
  policyCount: number;
  activePolicyCount: number;
  /** Annualized premium of active policies, centavos. */
  annualPremiumCents: number;
  nextBirthday: string;
  turningAge: number;
  lastContactedAt?: string;
  clientSince: string;
  archived: boolean;
}

export interface ClientPolicySummary {
  id: string;
  policyNumber: string;
  productName: string;
  productType: ProductType;
  status: PolicyStatus;
  mode: PaymentMode;
  premiumCents: number;
  issueDate: string;
  nextAnniversary?: string;
  /** Overdue installments with a balance on this policy (derived). */
  overdueCount: number;
}

export interface ClientDetail extends Omit<Client, 'archivedAt'> {
  fullName: string;
  archived: boolean;
  archivedAt?: string;
  age: number;
  nextBirthday: string;
  turningAge: number;
  policies: ClientPolicySummary[];
  annualPremiumCents: number;
  overdueCents: number;
  tasks: Task[];
  timeline: Activity[];
}

/** Form → API payload for create/update. */
export interface ClientInput {
  firstName: string;
  middleName?: string;
  lastName: string;
  suffix?: string;
  sex?: Sex;
  civilStatus?: CivilStatus;
  birthDate: string;
  phone: string;
  email: string;
  address?: Address;
  /** Only when it differs from the residence address. */
  mailingAddress?: Address;
  occupation?: string;
  employer?: string;
  incomeBand?: IncomeBand;
  status: ClientStatus;
  source?: string;
  tags: string[];
  /** Issue date of the client's first policy (existing clients go back to 2015). Ignored for prospects. */
  clientSince?: string;
}

export interface DependentInput {
  name: string;
  relationship: DependentRelationship;
  birthDate?: string;
  isBeneficiary: boolean;
  percent: number;
}

export interface DocumentInput {
  name: string;
  category: DocumentCategory;
  sizeBytes: number;
  mimeType: string;
  /** The file itself (data URL); stored privately by the real backend. */
  content?: string;
}
