// Deterministic synthetic seed (no real people, no Math.random). Dates are generated relative to *today in Manila*,
// so the demo always has upcoming birthdays, overdue installments and so on. Every dashboard figure is derived from
// this data — nothing on the dashboard is hardcoded (Phase 4 rule).
import type { Activity, Task, TaskCategory, TaskPriority, User } from '@/types';
import type { Appointment, Client, ClientStatus, EmailDraft, Installment, Opportunity, OpportunityStage, PaymentMethod, PaymentMode, Policy, ProductType } from '@/types/domain';
import { addDays, addMonths, dayOffset, todayManila } from '@/lib/manila';
import { MODE_MONTHS, MODE_PER_YEAR } from '@/lib/premiums';
import { hoursAgo } from '@/lib/utils';
import type { ModuleSeed } from './seedModules';
import { buildModuleSeed } from './seedModules';

export const mockUser: User = {
  id: 'u_1',
  name: 'Danina Roselle Matulac',
  email: 'danina.matulac@advisor.ph',
  role: 'Financial Advisor',
  agentCode: 'AGT-70412',
};

const FIRST = ['Maria', 'Jose', 'Ana', 'Miguel', 'Patricia', 'Rafael', 'Kristine', 'Carlo', 'Bea', 'Mark', 'Liza', 'Jerome', 'Camille', 'Paolo', 'Isabel', 'Daniel', 'Katrina', 'Gabriel', 'Nicole', 'Adrian', 'Sofia', 'Joel', 'Trisha', 'Enzo'];
const LAST = ['Santos', 'Reyes', 'Cruz', 'Bautista', 'Ocampo', 'Garcia', 'Mendoza', 'Torres', 'Navarro', 'Fernandez', 'Lim', 'Tan', 'Castillo', 'Villanueva', 'Ramos', 'Dizon', 'Aquino', 'Salazar', 'Domingo', 'Pascual', 'Gonzales', 'Rivera', 'Soriano', 'Valdez', 'Mercado'];
const CITIES = ['Makati', 'Quezon City', 'Pasig', 'Taguig', 'Mandaluyong', 'Cebu City', 'Davao City', 'Cavite'];
const EMPLOYERS = ['Self-employed', 'Metro Bank', 'City Hospital', 'DepEd', 'Tech Solutions Inc.', 'BPO Hub Corp.', 'Local Government'];
const SOURCES = ['Referral', 'Social media', 'Event', 'Walk-in', 'Existing client'];
const CIVIL = ['single', 'married', 'married', 'widowed', 'separated'] as const;
const BANDS = ['below_20k', '20k_50k', '50k_100k', '100k_250k', 'above_250k'] as const;
const OCCUPATIONS = ['Teacher', 'Engineer', 'Nurse', 'Business owner', 'Accountant', 'BPO team lead', 'Sales manager', 'Architect', 'Pharmacist', 'OFW', 'Government employee', 'Freelancer'];

const PRODUCTS: { name: string; type: ProductType; base: number }[] = [
  { name: 'Whole Life Protect', type: 'life', base: 18_000_00 },
  { name: 'Unit-Linked Growth Plan', type: 'investment_linked', base: 12_000_00 },
  { name: 'Health Shield Plus', type: 'health', base: 3_500_00 },
  { name: 'Education Fund Plan', type: 'education', base: 9_000_00 },
  { name: 'Term Life Basic', type: 'life', base: 2_800_00 },
  { name: 'Critical Illness Cover', type: 'health', base: 5_200_00 },
];
const MODES: PaymentMode[] = ['monthly', 'monthly', 'quarterly', 'semi_annual', 'annual', 'monthly'];
const METHODS: PaymentMethod[] = ['auto_debit', 'credit_card', 'bank_transfer', 'over_the_counter', 'gcash'];

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export interface SeedData extends Omit<ModuleSeed, 'drafts'> {
  user: User;
  clients: Client[];
  policies: Policy[];
  installments: Installment[];
  tasks: Task[];
  opportunities: Opportunity[];
  appointments: Appointment[];
  drafts: EmailDraft[];
  activities: Activity[];
}

export function buildSeed(): SeedData {
  const today = todayManila();
  const year = Number(today.slice(0, 4));

  // ---- Clients (120): 96 active, 14 prospects, 10 inactive --------------------------------------------------
  const clients: Client[] = Array.from({ length: 120 }, (_, i) => {
    const status: ClientStatus = i < 96 ? 'active' : i < 110 ? 'prospect' : 'inactive';
    // Birthdays spread through the year; the first 24 land inside the next 30 days so the demo always has some.
    const bdOffset = i < 24 ? (i * 31) % 30 : 30 + ((i * 53) % 330);
    const bd = addDays(today, bdOffset);
    const birthYear = year - (24 + ((i * 7) % 38));
    // Existing clients joined any time from early 2015 (up to 141 months ago); i ≥ 80 joined this or last month.
    const joinedMonthsAgo = status === 'prospect' ? 0 : i >= 80 ? (i % 2) : 1 + ((i * 37) % 141);
    return {
      id: `c_${pad(i + 1, 3)}`,
      firstName: FIRST[i % FIRST.length],
      lastName: LAST[(i * 7 + Math.floor(i / FIRST.length)) % LAST.length],
      email: `client${pad(i + 1, 3)}@example.test`,
      phone: `0917${pad((1000000 + i * 7919) % 10000000, 7)}`,
      birthDate: `${birthYear}-${bd.slice(5)}`,
      status,
      clientSince: addDays(addMonths(today, -joinedMonthsAgo), -((i * 3) % 20)),
      occupation: OCCUPATIONS[i % OCCUPATIONS.length],
      employer: EMPLOYERS[i % EMPLOYERS.length],
      sex: i % 2 ? 'female' : 'male',
      civilStatus: CIVIL[i % CIVIL.length],
      incomeBand: i % 4 === 0 ? undefined : BANDS[i % BANDS.length],
      address: { line1: `${10 + i} Mabini Street`, city: CITIES[i % CITIES.length], province: i % 8 < 5 ? 'Metro Manila' : 'Other', zip: String(1000 + ((i * 37) % 900)) },
      source: SOURCES[i % SOURCES.length],
      tags: i % 11 === 0 ? ['VIP'] : i % 7 === 0 ? ['Referral'] : i % 9 === 0 ? ['Education plan'] : [],
      lastContactedAt: addDays(today, -((i * 3) % 45)),
      dependents:
        i % 3 === 0
          ? [
              { id: `d_${i}_1`, name: `${FIRST[(i + 5) % FIRST.length]} ${LAST[(i * 7 + Math.floor(i / FIRST.length)) % LAST.length]}`, relationship: 'spouse', birthDate: `${birthYear + 1}-${bd.slice(5)}`, isBeneficiary: true, percent: i % 2 ? 60 : 100 },
              ...(i % 2 ? [{ id: `d_${i}_2`, name: `${FIRST[(i + 9) % FIRST.length]} Jr.`, relationship: 'child' as const, birthDate: `${year - 8}-06-15`, isBeneficiary: true, percent: 40 }] : []),
            ]
          : [],
      documents: i % 13 === 0 ? [{ id: `doc_${i}`, name: 'valid-id.pdf', category: 'id', sizeBytes: 240_000 + i * 1000, mimeType: 'application/pdf', uploadedAt: addDays(today, -30) + 'T08:00:00.000Z' }] : [],
      notes: i % 5 === 0 ? [{ id: `n_${i}`, body: 'Prefers calls in the evening. Interested in an education plan for the kids.', createdAt: addDays(today, -12) + 'T10:00:00.000Z' }] : [],
    };
  });

  // ---- Policies & installments ---------------------------------------------------------------------------
  const policies: Policy[] = [];
  const installments: Installment[] = [];
  let policySeq = 0;

  clients
    .filter((c) => c.status === 'active' || c.status === 'inactive')
    .forEach((c, ci) => {
      const count = 1 + ((ci * 5) % 3 === 0 ? 2 : ci % 2); // 1–3 policies
      for (let k = 0; k < count; k++) {
        const prod = PRODUCTS[(ci + k * 2) % PRODUCTS.length];
        const mode = MODES[(ci + k) % MODES.length];
        // Issue dates over the last ~40 months; ~12 policies issued this month, ~10 last month (sales chart).
        // ~12 issued this month, ~10 last month (sales chart); the rest spread back to early 2015.
        const monthsAgo = policySeq < 12 ? 0 : policySeq < 22 ? 1 : 2 + ((policySeq * 7) % 139);
        const issueDate = addDays(addMonths(today, -monthsAgo), -((policySeq * 4) % 24));
        const day = Math.min(Number(issueDate.slice(8)), 28);
        const firstDue = `${issueDate.slice(0, 8)}${pad(day)}`;
        const premiumCents = Math.round((prod.base * (0.7 + ((policySeq * 13) % 9) / 10)) / 100) * 100;
        const inForce = c.status === 'active' || policySeq % 4 !== 0;
        const lapsed = !inForce;
        const policy: Policy = {
          id: `p_${pad(policySeq + 1, 3)}`,
          policyNumber: `PL-${100000 + policySeq * 17}`,
          ownerId: c.id,
          productName: prod.name,
          productType: prod.type,
          status: lapsed ? 'lapsed' : 'in_force',
          issueDate,
          premiumCents,
          mode,
          paymentMethod: METHODS[policySeq % METHODS.length],
          insured: { name: `${c.firstName} ${c.lastName}`, relationship: 'self', birthDate: c.birthDate },
          sumAssuredCents: Math.round((premiumCents * MODE_PER_YEAR[mode] * 15) / 100_000) * 100_000,
          beneficiaries: c.dependents
            .filter((d) => d.isBeneficiary)
            .map((d, bi) => ({ id: `pb_${pad(policySeq + 1, 3)}_${bi}`, name: d.name, relationship: d.relationship, percent: d.percent })),
          documents: policySeq % 6 === 0 ? [{ id: `pdoc_${pad(policySeq + 1, 3)}`, name: `contract-${100000 + policySeq * 17}.pdf`, category: 'contract', sizeBytes: 480_000 + policySeq * 1000, mimeType: 'application/pdf', uploadedAt: `${issueDate}T09:00:00.000Z` }] : [],
          history: [
            ...(lapsed ? [{ id: `ph_${pad(policySeq + 1, 3)}_2`, at: `${addDays(today, -20)}T09:00:00.000Z`, kind: 'status' as const, message: 'Status changed from In force to Lapsed', reason: 'Premium unpaid beyond the grace period' }] : []),
            { id: `ph_${pad(policySeq + 1, 3)}_1`, at: `${issueDate}T08:00:00.000Z`, kind: 'created' as const, message: 'Policy registered' },
          ],
        };
        policies.push(policy);

        if (!lapsed) {
          // Installments from ~90 days ago to ~60 days ahead (enough for pending/overdue/upcoming views).
          const step = MODE_MONTHS[mode];
          let due = firstDue;
          let no = 1;
          while (due < addDays(today, 60)) {
            if (due >= addDays(today, -90) || no === 1) {
              const inst: Installment = { id: `i_${policy.id}_${no}`, policyId: policy.id, ownerId: c.id, installmentNo: no, dueDate: due, amountCents: premiumCents, payments: [] };
              const past = due < today;
              if (past) {
                // Deterministic mix: mostly paid+verified, with a stable minority overdue / partial / awaiting verification.
                // Only a policy's latest past installment can be unpaid / partial / unverified, so roughly 1 in 10
                // policies is flagged instead of nearly all of them. Older installments are settled.
                const latest = addMonths(due, step) >= today;
                const r = latest ? (policySeq % 9 === 0 ? 0 : policySeq % 11 === 3 ? 1 : policySeq % 7 === 2 ? 2 : 3) : 3;
                const payDate = addDays(due, r % 4);
                const common = { id: `pay_${inst.id}`, method: policy.paymentMethod, reference: `TXN-${policySeq}${no}` };
                if (r === 0) {
                  /* overdue: nothing received */
                } else if (r === 1) {
                  inst.payments.push({ ...common, date: payDate <= today ? payDate : today, amountCents: Math.round(premiumCents / 2 / 100) * 100, verified: true });
                } else if (r === 2) {
                  inst.payments.push({ ...common, date: payDate <= today ? payDate : today, amountCents: premiumCents, verified: false, receiptName: `receipt-${inst.id}.pdf` });
                } else {
                  inst.payments.push({ ...common, date: payDate <= today ? payDate : today, amountCents: premiumCents, verified: true });
                }
              }
              if (!past && no > 1 && due <= addDays(today, 3) && (policySeq + no) % 9 === 0) {
                // A few installments paid slightly ahead of the due date, still awaiting verification.
                inst.payments.push({ id: `pay_${inst.id}`, date: today, amountCents: premiumCents, method: policy.paymentMethod, reference: `TXN-E${policySeq}`, verified: false });
              }
              installments.push(inst);
            }
            due = addMonths(due, step);
            no += 1;
          }
        }
        policySeq += 1;
      }
    });

  // A client's issue date ("client since") is the issue date of their earliest policy.
  const firstIssue = new Map<string, string>();
  policies.forEach((p) => {
    const cur = firstIssue.get(p.ownerId);
    if (!cur || p.issueDate < cur) firstIssue.set(p.ownerId, p.issueDate);
  });
  clients.forEach((c) => {
    const d = firstIssue.get(c.id);
    if (d && c.status !== 'prospect') c.clientSince = d;
  });

  // ---- Opportunities (pipeline) -----------------------------------------------------------------------------
  const stages: OpportunityStage[] = ['lead', 'initial_contact', 'needs_analysis', 'presentation', 'follow_up', 'application', 'closed_won', 'closed_lost'];
  const prob: Record<OpportunityStage, number> = { lead: 10, initial_contact: 20, needs_analysis: 35, presentation: 50, follow_up: 60, application: 80, closed_won: 100, closed_lost: 0 };
  const oppClients = clients.filter((c) => c.status === 'prospect' || c.status === 'active');
  const opportunities: Opportunity[] = Array.from({ length: 30 }, (_, i) => {
    const stage = stages[(i * 3 + Math.floor(i / 4)) % stages.length];
    const client = oppClients[(i * 5) % oppClients.length];
    return {
      id: `o_${pad(i + 1, 3)}`,
      clientId: client.id,
      title: `${PRODUCTS[i % PRODUCTS.length].name} for ${client.firstName} ${client.lastName}`,
      stage,
      expectedPremiumCents: Math.round((PRODUCTS[i % PRODUCTS.length].base * (6 + (i % 5))) / 100) * 100,
      probability: prob[stage],
      updatedAt: addDays(today, -(i % 14)),
    };
  });

  // ---- Tasks ------------------------------------------------------------------------------------------------
  const cats: TaskCategory[] = ['Follow-up', 'Policy Review', 'Delivery', 'After Sales', 'Meeting', 'Admin'];
  const pris: TaskPriority[] = ['High', 'Medium', 'Low'];
  const titles = ['Call about premium due', 'Send policy illustration', 'Follow up on requirements', 'Annual review prep', 'Deliver policy contract', 'Check beneficiary details', 'Confirm appointment', 'Send thank-you note'];
  const tasks: Task[] = Array.from({ length: 56 }, (_, i) => {
    // Offsets: 6 today, 7 overdue, the rest spread over the previous 4 weeks (mostly done) and next 2 weeks.
    const offset = i < 6 ? 0 : i < 13 ? -(1 + (i % 6)) : i < 40 ? -(7 + ((i * 3) % 21)) : 1 + ((i * 2) % 14);
    const c = clients[(i * 7) % clients.length];
    const completed = offset < 0 ? !(i >= 6 && i < 13) && i % 9 !== 0 : i === 3;
    return {
      id: `t_${pad(i + 1, 3)}`,
      title: titles[i % titles.length],
      clientName: `${c.firstName} ${c.lastName}`,
      clientId: c.id,
      dueDate: addDays(today, offset),
      dueTime: offset === 0 ? `${pad(9 + (i % 8))}:${i % 2 ? '30' : '00'}` : undefined,
      priority: pris[i % 3],
      status: completed ? 'Completed' : 'Pending',
      category: cats[i % cats.length],
    };
  });

  // ---- Appointments, drafts, activities ----------------------------------------------------------------------
  const appointments: Appointment[] = [
    { id: 'a_1', type: 'Meeting', clientName: `${clients[5].firstName} ${clients[5].lastName}`, title: 'Retirement planning consult', date: dayOffset(3), time: '10:00', detail: 'Coffee shop, BGC' },
    { id: 'a_2', type: 'Policy Review', clientName: `${clients[9].firstName} ${clients[9].lastName}`, title: 'Annual coverage review', date: dayOffset(6) },
    { id: 'a_3', type: 'Consultation', clientName: `${clients[14].firstName} ${clients[14].lastName}`, title: 'Education fund consultation', date: dayOffset(9), time: '14:00' },
    { id: 'a_4', type: 'Policy Review', clientName: `${clients[16].firstName} ${clients[16].lastName}`, title: 'Annual coverage review', date: dayOffset(-4), status: 'done', completed: true },
    { id: 'a_5', type: 'Meeting', clientName: `${clients[18].firstName} ${clients[18].lastName}`, title: 'Fund performance meeting', date: dayOffset(-2), status: 'no_show', completed: true },
    { id: 'a_6', type: 'Consultation', clientName: `${clients[22].firstName} ${clients[22].lastName}`, title: 'Health coverage consultation', date: dayOffset(-1) },
  ];

  const name = (c: Client) => `${c.firstName} ${c.lastName}`;
  const activities: Activity[] = [
    { id: 'act_1', type: 'payment', message: `Premium payment received — ${name(clients[3])}`, clientId: clients[3].id, timestamp: hoursAgo(1.2) },
    { id: 'act_2', type: 'pipeline', message: `${name(clients[7])} moved to Presentation`, clientId: clients[7].id, timestamp: hoursAgo(3) },
    { id: 'act_3', type: 'email', message: `Birthday greeting sent to ${name(clients[11])}`, clientId: clients[11].id, timestamp: hoursAgo(6) },
    { id: 'act_4', type: 'policy', message: `Policy issued for ${name(clients[20])}`, clientId: clients[20].id, timestamp: hoursAgo(22) },
    { id: 'act_5', type: 'client', message: `New prospect added: ${name(clients[100])}`, clientId: clients[100].id, timestamp: hoursAgo(27) },
    { id: 'act_6', type: 'task', message: `Completed policy review with ${name(clients[16])}`, clientId: clients[16].id, timestamp: hoursAgo(30) },
  ];

  const modules = buildModuleSeed({ today, clients, policies, installments, advisor: { name: mockUser.name, email: mockUser.email } });
  const { drafts, ...rest } = modules;

  return { user: mockUser, clients, policies, installments, tasks, opportunities, appointments, drafts, activities, ...rest };
}
