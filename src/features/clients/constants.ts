import type { BadgeTone } from '@/components/ui/Badge';
import type { CivilStatus, ClientStatus, DependentRelationship, DocumentCategory, IncomeBand, Sex } from '@/types/domain';

/** Orphaned Client: inherited from an advisor who left the company; treated like an active client. */
export const STATUS_LABEL: Record<ClientStatus, string> = { prospect: 'Prospect', active: 'Active', orphaned: 'Orphaned Client', inactive: 'Inactive' };
export const STATUS_TONE: Record<ClientStatus, BadgeTone> = { prospect: 'gold', active: 'success', orphaned: 'info', inactive: 'neutral' };

export const SEX_LABEL: Record<Sex, string> = { male: 'Male', female: 'Female', other: 'Other' };
export const CIVIL_LABEL: Record<CivilStatus, string> = { single: 'Single', married: 'Married', widowed: 'Widowed', separated: 'Separated', other: 'Other' };
export const INCOME_LABEL: Record<IncomeBand, string> = {
  below_20k: 'Below ₱20,000',
  '20k_50k': '₱20,000 – ₱50,000',
  '50k_100k': '₱50,000 – ₱100,000',
  '100k_250k': '₱100,000 – ₱250,000',
  above_250k: 'Above ₱250,000',
};
export const RELATIONSHIP_LABEL: Record<DependentRelationship, string> = { spouse: 'Spouse', child: 'Child', parent: 'Parent', sibling: 'Sibling', other: 'Other' };
export const DOC_CATEGORY_LABEL: Record<DocumentCategory, string> = { id: 'Valid ID', application: 'Application', medical: 'Medical', financial: 'Financial', other: 'Other' };

export const SOURCES = ['Referral', 'Social media', 'Event', 'Walk-in', 'Existing client', 'Other'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
