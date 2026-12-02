import type { BadgeTone } from '@/components/ui/Badge';
import type { BeneficiaryDesignation, InsuredRelationship, PaymentMethod, PolicyDocumentCategory, PolicyStatus, PremiumPayingStatus, ProductType } from '@/types/domain';

export const PRODUCT_LABEL: Record<ProductType, string> = { life: 'Life', health: 'Health', investment_linked: 'Investment-linked', education: 'Education', other: 'Other' };
export const METHOD_LABEL: Record<PaymentMethod, string> = { credit_card: 'Credit card', auto_debit: 'Auto-debit', bank_transfer: 'Bank transfer', over_the_counter: 'Over the counter', gcash: 'GCash', token_payment: 'Token payment', other: 'Other' };
/** Premium status as printed on the insurer's Policy Information Report. */
export const PREMIUM_PAYING_LABEL: Record<PremiumPayingStatus, string> = { premium_paying: 'Premium paying', fully_paid: 'Fully paid', premium_holiday: 'Premium holiday', waived: 'Premium waived' };
export const DESIGNATION_LABEL: Record<BeneficiaryDesignation, string> = { primary: 'Primary', secondary: 'Secondary' };
export const POLICY_TONE: Record<PolicyStatus, BadgeTone> = { in_force: 'success', reinstated: 'success', pending: 'warning', lapsed: 'danger', surrendered: 'neutral', matured: 'neutral', cancelled: 'neutral', declined: 'neutral' };
export const POLICY_DOC_LABEL: Record<PolicyDocumentCategory, string> = { contract: 'Policy contract', application: 'Application', illustration: 'Illustration', receipt: 'Receipt', signed_acknowledgement: 'Signed acknowledgement', other: 'Other' };
export const INSURED_LABEL: Record<InsuredRelationship, string> = { self: 'The owner (self)', spouse: 'Spouse', child: 'Child', parent: 'Parent', sibling: 'Sibling', other: 'Other' };

/** Plain-language effect of moving to each status, shown before the advisor confirms. */
export const STATUS_EFFECT: Record<PolicyStatus, string[]> = {
  pending: [],
  in_force: ['The policy starts counting in client totals, anniversaries and premium tracking.'],
  reinstated: ['The policy counts again in totals, anniversaries and premium tracking.'],
  lapsed: ['The policy stops counting in client totals and premium reminders.', 'Nothing is sent to the client. You can reinstate it later.'],
  surrendered: ['The policy is closed and can no longer be edited.'],
  matured: ['The policy is closed and can no longer be edited.'],
  cancelled: ['The policy is closed and can no longer be edited.'],
  declined: ['The policy is closed and can no longer be edited.'],
};
