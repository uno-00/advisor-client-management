// Synthetic data for the modules after Policies. Deterministic and relative to today (Asia/Manila), so every
// module always has something upcoming, due, overdue and finished to show. No real people or contact details.
import type { Client, EmailDraft, Installment, Policy, ProductType } from '@/types/domain';
import type {
  AdvisorSettings,
  AfterSalesRecord,
  AfterSalesType,
  AuditEntry,
  ClientUpdate,
  BackupRecord,
  DeliveryMethod,
  DeliveryStatus,
  EmailTemplate,
  ImportJob,
  LapseFollowUp,
  NewBusinessCase,
  NewBusinessStage,
  PolicyDelivery,
  PolicyReview,
  ReviewStatus,
} from '@/types/modules';
import { addDays, nextOccurrence } from '@/lib/manila';
import { daysOverdue, isOverdue } from '@/lib/premiums';
import { isActivePolicy } from '@/lib/policyRules';
import { NB_REQUIREMENT_DEFS } from '@/lib/newBusiness';
import { DEFAULT_LAPSE_DAYS, DEFAULT_MONTHLY_TARGET_CENTS } from '@/services/adapters/mock/selectors';

const pad = (n: number, w = 3) => String(n).padStart(w, '0');
const at = (date: string, hh = 9) => `${date}T${String(hh).padStart(2, '0')}:00:00.000Z`;

export interface ModuleSeed {
  reviews: PolicyReview[];
  deliveries: PolicyDelivery[];
  afterSales: AfterSalesRecord[];
  newBusiness: NewBusinessCase[];
  lapseFollowUps: LapseFollowUp[];
  templates: EmailTemplate[];
  settings: AdvisorSettings;
  imports: ImportJob[];
  backups: BackupRecord[];
  audit: AuditEntry[];
  drafts: EmailDraft[];
  clientUpdates: ClientUpdate[];
}

const TEMPLATES: EmailTemplate[] = [
  { id: 'tpl_bday', name: 'Birthday greeting', category: 'birthday', subject: 'Happy birthday, {{first_name}}!', body: 'Hi {{first_name}},\n\nWishing you a wonderful birthday filled with good health and joy. Thank you for trusting me with your family’s protection.\n\nWarm regards,\n{{advisor_name}}' },
  { id: 'tpl_anniv', name: 'Policy anniversary', category: 'anniversary', subject: 'Happy policy anniversary, {{first_name}}', body: 'Hi {{first_name}},\n\nToday marks another year with your policy {{policy_number}}. Thank you for staying protected. I would be glad to schedule a short review whenever you are free.\n\nWarm regards,\n{{advisor_name}}' },
  { id: 'tpl_prem', name: 'Premium reminder', category: 'premium_reminder', subject: 'Friendly reminder: premium due {{due_date}}', body: 'Hi {{first_name}},\n\nThis is a gentle reminder that the premium of {{amount}} for policy {{policy_number}} is due on {{due_date}}. If you have already paid, please disregard this message.\n\nThank you,\n{{advisor_name}}' },
  { id: 'tpl_prem_late', name: 'Premium past due', category: 'premium_reminder', subject: 'Premium for policy {{policy_number}} is past due', body: 'Hi {{first_name}},\n\nOur records show the premium of {{amount}} for policy {{policy_number}} was due on {{due_date}} and is still unpaid. Please let me know if you need help with the payment options.\n\nThank you,\n{{advisor_name}}' },
  { id: 'tpl_review', name: 'Policy review invitation', category: 'policy_review', subject: 'Let’s review your coverage, {{first_name}}', body: 'Hi {{first_name}},\n\nIt is a good time to review your policy {{policy_number}} to make sure it still fits your needs. May I set a 20-minute call or meeting this week?\n\nBest,\n{{advisor_name}}' },
  { id: 'tpl_deliv', name: 'Policy delivery schedule', category: 'delivery', subject: 'Your policy is ready for delivery', body: 'Hi {{first_name}},\n\nYour policy {{policy_number}} is ready. When would be a good time for me to deliver it and walk you through the details?\n\nBest,\n{{advisor_name}}' },
  { id: 'tpl_thanks', name: 'Thank you after purchase', category: 'after_sales', subject: 'Thank you, {{first_name}}', body: 'Hi {{first_name}},\n\nThank you for choosing to protect your family. Please reach out any time you have questions about your policy.\n\nWarm regards,\n{{advisor_name}}' },
  { id: 'tpl_gen', name: 'General follow-up', category: 'general', subject: 'Checking in', body: 'Hi {{first_name}},\n\nJust checking in to see how you are doing and whether there is anything I can help with.\n\nBest,\n{{advisor_name}}' },
];

const NB_PRODUCTS: { name: string; type: ProductType; base: number }[] = [
  { name: 'Whole Life Protect', type: 'life', base: 18_000_00 },
  { name: 'Unit-Linked Growth Plan', type: 'investment_linked', base: 12_000_00 },
  { name: 'Health Shield Plus', type: 'health', base: 3_500_00 },
  { name: 'Education Fund Plan', type: 'education', base: 9_000_00 },
];

export function buildModuleSeed(input: { today: string; clients: Client[]; policies: Policy[]; installments: Installment[]; advisor: { name: string; email: string } }): ModuleSeed {
  const { today, clients, policies, installments, advisor } = input;
  const active = policies.filter((p) => isActivePolicy(p.status));

  // ---- Policy reviews: one per anniversary for a spread of active policies ----------------------------------
  const reviews: PolicyReview[] = active
    .filter((_, i) => i % 3 === 0)
    .slice(0, 36)
    .map((p, i) => {
      const next = nextOccurrence(p.issueDate, today).date;
      const prev = addDays(next, -365);
      const k = i % 6;
      // 0,1: last year's review done; 2 and 5: scheduled; 3: to schedule soon; 4: overdue, never scheduled.
      const status: ReviewStatus = k <= 1 ? 'completed' : k === 2 || k === 5 ? 'scheduled' : 'to_schedule';
      const dueDate = k <= 1 ? prev : k === 4 ? addDays(today, -(5 + i)) : k === 3 ? addDays(today, 3 + (i % 20)) : next;
      return {
        id: `rv_${pad(i + 1)}`,
        policyId: p.id,
        clientId: p.ownerId,
        dueDate,
        status,
        scheduledDate: status === 'scheduled' ? addDays(today, k === 2 ? 2 + (i % 5) : 20 + (i % 25)) : status === 'completed' ? addDays(dueDate, 2) : undefined,
        completedDate: status === 'completed' ? addDays(dueDate, 2) : undefined,
        outcome: status === 'completed' ? ['Coverage adequate', 'Increase coverage discussed', 'Added a rider request', 'Beneficiary updated'][i % 4] : undefined,
        notes: status === 'completed' ? 'Client reviewed the benefits and asked about the next steps.' : undefined,
      };
    });

  // ---- Policy deliveries: the most recently issued policies --------------------------------------------------
  const recent = [...policies].sort((a, b) => b.issueDate.localeCompare(a.issueDate)).slice(0, 14);
  const dStatus: DeliveryStatus[] = ['for_delivery', 'scheduled', 'delivered', 'signed_returned'];
  const dMethod: DeliveryMethod[] = ['in_person', 'courier', 'email', 'in_person'];
  const deliveries: PolicyDelivery[] = recent.map((p, i) => {
    const status = dStatus[i % 4];
    return {
      id: `dl_${pad(i + 1)}`,
      policyId: p.id,
      clientId: p.ownerId,
      status,
      method: dMethod[i % 4],
      scheduledDate: status === 'scheduled' ? addDays(today, 1 + (i % 6)) : status === 'for_delivery' ? undefined : addDays(today, -(2 + i)),
      deliveredDate: status === 'delivered' || status === 'signed_returned' ? addDays(today, -(1 + i)) : undefined,
      signedDocumentName: status === 'signed_returned' ? `signed-acknowledgement-${p.policyNumber}.pdf` : undefined,
      notes: status === 'for_delivery' ? 'Contract received from the insurer.' : undefined,
    };
  });

  // ---- After sales -------------------------------------------------------------------------------------------
  const asTypes: AfterSalesType[] = ['welcome_call', 'thank_you', 'check_in', 'service_request', 'customer_info_update', 'claim_assistance'];
  const afterSales: AfterSalesRecord[] = Array.from({ length: 24 }, (_, i) => {
    const p = recent[i % recent.length];
    const done = i % 3 === 0;
    const due = done ? addDays(today, -(3 + i)) : i % 4 === 1 ? addDays(today, -(1 + (i % 5))) : addDays(today, i % 12);
    return {
      id: `as_${pad(i + 1)}`,
      clientId: p.ownerId,
      policyId: p.id,
      type: asTypes[i % asTypes.length],
      status: done ? 'done' : 'open',
      dueDate: due,
      completedDate: done ? due : undefined,
      notes: done ? 'Client was reached and is satisfied.' : undefined,
    };
  });

  // ---- New business (applications in progress) ---------------------------------------------------------------
  const stages: NewBusinessStage[] = ['submitted', 'requirements', 'underwriting', 'approved', 'issued', 'declined'];
  const nbClients = clients.filter((c) => c.status !== 'inactive' && !c.archivedAt);
  const newBusiness: NewBusinessCase[] = Array.from({ length: 16 }, (_, i) => {
    const prod = NB_PRODUCTS[i % NB_PRODUCTS.length];
    const stage = stages[(i * 5) % stages.length];
    // Every 4th applicant needs a medical exam; the others are healthy, so it is "Not needed".
    const medical = i % 4 === 0;
    const done = (key: string, idx: number) =>
      stage === 'approved' || stage === 'issued' ? true : stage === 'underwriting' ? key !== 'initial_premium' : idx < (stage === 'submitted' ? 1 : 2);
    return {
      id: `nb_${pad(i + 1)}`,
      clientId: nbClients[(i * 11 + 3) % nbClients.length].id,
      productName: prod.name,
      productType: prod.type,
      apeCents: Math.round((prod.base * (6 + (i % 5))) / 100) * 100,
      stage,
      submittedDate: addDays(today, -(2 + i * 2)),
      requirements: NB_REQUIREMENT_DEFS.map((d, r) => {
        const required = d.conditional ? medical : true;
        return { id: `nbr_${i}_${r}`, key: d.key, label: d.label, required, received: required && done(d.key, r) };
      }),
      notes: stage === 'declined' ? 'Declined by underwriting; client informed.' : undefined,
    };
  });

  // ---- Lapse follow-ups: contacts made on overdue installments -----------------------------------------------
  const flagged = installments.filter((i) => isOverdue(i) && daysOverdue(i) >= DEFAULT_LAPSE_DAYS).slice(0, 14);
  const channels = ['call', 'sms', 'email', 'visit'] as const;
  const lapseFollowUps: LapseFollowUp[] = flagged.flatMap((inst, i) =>
    i % 3 === 2
      ? []
      : [
          {
            id: `lf_${pad(i + 1)}`,
            installmentId: inst.id,
            policyId: inst.policyId,
            clientId: inst.ownerId,
            at: at(addDays(today, -(1 + (i % 6))), 8 + (i % 8)),
            channel: channels[i % 4],
            note: i % 2 ? 'Client promised to pay after payday.' : 'No answer. Will try again tomorrow.',
            promisedDate: i % 2 ? addDays(today, 2 + (i % 5)) : undefined,
          },
        ],
  );

  // ---- Email drafts, approvals and sent history --------------------------------------------------------------
  const drafts: EmailDraft[] = [];
  const kinds = ['birthday', 'premium_reminder', 'policy_review', 'anniversary', 'after_sales', 'general'] as const;
  const mk = (i: number, status: EmailDraft['status'], day: number): EmailDraft => {
    const c = clients[(i * 7 + 2) % 96];
    const kind = kinds[i % kinds.length];
    const tpl = TEMPLATES.find((t) => t.category === kind) ?? TEMPLATES[7];
    const created = addDays(today, day);
    return {
      id: `dr_${pad(i + 1)}`,
      clientId: c.id,
      to: c.email,
      subject: tpl.subject.replace('{{first_name}}', c.firstName).replace('{{policy_number}}', 'PL-100000').replace('{{due_date}}', addDays(today, 5)),
      status,
      source: i % 3 === 0 ? 'manual' : 'automation',
      kind,
      templateId: tpl.id,
      body: tpl.body.replace(/{{first_name}}/g, c.firstName).replace(/{{advisor_name}}/g, advisor.name),
      createdAt: at(created, 8),
      scheduledFor: status === 'approved' ? at(addDays(today, 1 + (i % 3)), 9) : undefined,
      sentAt: status === 'sent' ? at(addDays(created, 1), 10) : undefined,
    };
  };
  let n = 0;
  for (let k = 0; k < 7; k++) drafts.push(mk(n++, 'pending_approval', -(k % 3)));
  for (let k = 0; k < 3; k++) drafts.push(mk(n++, 'approved', -1));
  for (let k = 0; k < 14; k++) drafts.push(mk(n++, 'sent', -(2 + k * 2)));
  for (let k = 0; k < 2; k++) drafts.push(mk(n++, 'rejected', -(3 + k)));
  drafts.push(mk(n++, 'cancelled', -6));

  // ---- Settings, imports, backups, audit log -----------------------------------------------------------------
  const settings: AdvisorSettings = {
    profile: { name: advisor.name, email: advisor.email, phone: '09171234567', agency: 'Sample Agency (demo)', licenseNo: 'DEMO-0000' },
    automation: {
      birthdays: { enabled: true, days: [7, 3, 0] },
      anniversaries: { enabled: true, days: [7, 0] },
      premiumReminders: { enabled: true, days: [30, 15, 7, 0] },
      policyReviews: { enabled: true, days: [7, 1, 0] },
      lapseThresholdDays: DEFAULT_LAPSE_DAYS,
      requireApproval: true,
    },
    targets: { monthlyApeCents: DEFAULT_MONTHLY_TARGET_CENTS },
  };

  const imports: ImportJob[] = [
    { id: 'imp_1', fileName: 'clients-batch-1.xlsx', kind: 'clients', status: 'completed', total: 80, created: 74, updated: 4, skipped: 2, errors: 0, at: at(addDays(today, -40), 7) },
    { id: 'imp_2', fileName: 'policies-2026.xlsx', kind: 'policies', status: 'completed_with_errors', total: 120, created: 108, updated: 6, skipped: 2, errors: 4, at: at(addDays(today, -21), 7) },
    { id: 'imp_3', fileName: 'clients-referrals.csv', kind: 'clients', status: 'failed', total: 0, created: 0, updated: 0, skipped: 0, errors: 1, at: at(addDays(today, -9), 7) },
  ];
  const backups: BackupRecord[] = [
    { id: 'bk_1', at: at(addDays(today, -1), 18), kind: 'scheduled', sizeBytes: 2_480_000 },
    { id: 'bk_2', at: at(addDays(today, -8), 18), kind: 'scheduled', sizeBytes: 2_410_000 },
    { id: 'bk_3', at: at(addDays(today, -12), 11), kind: 'manual', sizeBytes: 2_390_000 },
  ];
  const audit: AuditEntry[] = [
    { id: 'au_1', at: at(today, 1), action: 'Signed in', target: advisor.email },
    { id: 'au_2', at: at(addDays(today, -1), 3), action: 'Approved email draft', target: 'Birthday greeting' },
    { id: 'au_3', at: at(addDays(today, -2), 5), action: 'Exported clients to CSV', target: '120 rows' },
    { id: 'au_4', at: at(addDays(today, -4), 2), action: 'Changed policy status', target: policies[0] ? `${policies[0].policyNumber} → In force` : 'Policy' },
    { id: 'au_5', at: at(addDays(today, -9), 7), action: 'Import failed', target: 'clients-referrals.csv' },
    { id: 'au_6', at: at(addDays(today, -12), 11), action: 'Created manual backup', target: '2.3 MB' },
  ];

  // ---- Client updates (mass emails with an optional picture) -------------------------------------------
  const activeWithEmail = clients.filter((c) => c.status === 'active' && !c.archivedAt && c.email).map((c) => c.id);
  const clientUpdates: ClientUpdate[] = [
    {
      id: 'cu_001',
      subject: 'Your fund value update for Q3 2026',
      body: 'Hi {{first_name}},\n\nThe Q3 2026 fund values are out. Markets were steady this quarter, and long-term plans remain on track. If you would like to go over your own policy\'s fund value, just reply and I will set a short call.\n\nThank you for your trust,\n{{advisor_name}}',
      recipientIds: activeWithEmail,
      status: 'sent',
      createdAt: at(addDays(today, -21), 8),
      sentAt: at(addDays(today, -21), 9),
    },
    {
      id: 'cu_002',
      subject: 'Merry Christmas from your advisor',
      body: 'Hi {{first_name}},\n\nWishing you and your family a joyful and peaceful Christmas. Thank you for letting me be part of your plans this year.\n\nWarm regards,\n{{advisor_name}}',
      recipientIds: activeWithEmail,
      status: 'draft',
      createdAt: at(addDays(today, -1), 10),
    },
  ];

  return { reviews, deliveries, afterSales, newBusiness, lapseFollowUps, templates: TEMPLATES, settings, imports, backups, audit, drafts, clientUpdates };
}
