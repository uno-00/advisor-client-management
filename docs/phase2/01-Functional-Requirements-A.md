# Functional Requirements, Part A (Modules 1–6)

Template per module: Purpose · Users · Features · Input fields · Output information · Actions · Validation rules · Statuses · Search & filters · Relationships · Expected behavior.

---
## 1. Dashboard

**Purpose:** One-screen daily briefing of what needs attention and how the practice is performing.
**Users:** Advisor.

**Features**
| ID | Requirement | Pri |
|---|---|---|
| FR-DSH-001 | Show 8 KPI cards: Total Clients, Active (In Force) Policies, Upcoming Birthdays, Upcoming Anniversaries, Anticipated Lapses, Pending After Sales, Active Prospects, Open Opportunities. | M |
| FR-DSH-002 | Each KPI links to its module with the matching filter pre-applied. | M |
| FR-DSH-003 | Each KPI shows change vs. the previous month where meaningful. | S |
| FR-DSH-004 | Panels: Today's Tasks, Overdue Tasks, Upcoming Events (next 14 days), Upcoming Premium Payments (next 14 days), Recent Activities (last 20), Pipeline Overview. | M |
| FR-DSH-005 | Charts: Client Growth (12 months), Policy Distribution by type, Monthly Sales (APE vs target), Task Completion (weekly). Each has a table alternative. | M |
| FR-DSH-006 | Tasks can be completed, rescheduled or opened directly from the dashboard. | M |
| FR-DSH-007 | A "Pending approvals" widget shows email drafts awaiting approval. | S |

**Inputs:** Time window selectors (this month / last 30 days / year-to-date). **Outputs:** counts, lists, charts. **Actions:** complete task, reschedule, open record, refresh.
**Validation:** Window start ≤ end; targets ≥ 0.
**Statuses:** n/a (read-mostly). **Search/filters:** period only.
**Relationships:** reads from every module; writes only via task actions.
**Expected behavior:** Loads in ≤ 2 s (NFR-PERF-01). Figures equal the underlying lists. Cached values refresh at most every 5 minutes and on any related write. KPI "Anticipated Lapses" equals the count shown in the Anticipated Lapses module.

---
## 2. Client Management

**Purpose:** Authoritative record of every client and prospect.
**Users:** Advisor.

**Features**
| ID | Requirement | Pri |
|---|---|---|
| FR-CLI-001 | Create, view, edit, archive, restore clients. | M |
| FR-CLI-002 | Client profile tabs: Overview, Policies, Opportunities, Tasks, Emails, Notes, Documents-reference (links only), Timeline. | M |
| FR-CLI-003 | A person is a **Prospect** or **Client**; conversion rules in BR-CLI. | M |
| FR-CLI-004 | Multiple phones and emails per client, one marked primary. | M |
| FR-CLI-005 | Tags (e.g. VIP, Referral) and a free-text notes log with timestamps. | S |
| FR-CLI-006 | Link family members/relationships between client records (spouse, child, parent, beneficiary-of). | S (see Q8) |
| FR-CLI-007 | Referral source and "referred by" link. | S |
| FR-CLI-008 | Communication preferences: email opt-out flag, preferred greeting name, language. | M |
| FR-CLI-009 | Duplicate warning on create (BR-CLI-03). | M |
| FR-CLI-010 | Bulk actions: add tag, create task, prepare email, export. | S |
| FR-CLI-011 | Merge two duplicate clients (policies, tasks, notes move to the survivor; merge is audited). | C |

**Input fields**
| Field | Type | Required | Rule |
|---|---|---|---|
| First name, Last name | text | Yes | 1–60 chars, letters/space/hyphen/apostrophe/period |
| Middle name, Suffix, Nickname | text | No | ≤ 40 chars |
| Sex | enum | No | Male / Female / Other / Not stated |
| Civil status | enum | No | Single, Married, Widowed, Separated, Other |
| Birth date | date | Yes for Client; recommended for Prospect | Past date; age 0–110 |
| Mobile | text | One of mobile/email required | PH format `+639XXXXXXXXX` or `09XXXXXXXXX`, normalized to E.164 |
| Email | text | One of mobile/email required | RFC-valid; lowercase; unique per advisor (warning, not hard block) |
| Address (line, city/municipality, province, ZIP) | text | No | ZIP 4 digits if given |
| Occupation, Employer | text | No | ≤ 80 chars |
| Estimated monthly income band | enum | No | Optional, sensitive |
| Status | enum | Yes | Prospect / Client / Inactive |
| Source | enum + text | No | Referral, Social, Event, Walk-in, Other |
| Client since | date | Auto | Set on conversion (BR-CLI-02) |
| Notes, tags | text | No | ≤ 2,000 chars per note |

**Output information:** profile header (name, age, status, tags), contact card, policy count and total annual premium, next birthday, next anniversary, open tasks, last contact date, timeline.
**Actions:** Add, edit, archive/restore, convert prospect, add note, create task, prepare email, add policy, add opportunity, export.
**Statuses:** Prospect → Client → Inactive; Archived (soft-deleted).
**Search & filters:** name (partial, accent-insensitive), phone, email, policy number; filters: status, tag, birth month, has active policy, no policy, last contacted before date, source, city.
**Relationships:** 1 client → N policies, N opportunities, N tasks, N email messages, N notes, N reviews/deliveries/after-sales items; self-relationships for family.
**Expected behavior:** Saving a birth date immediately creates the next-birthday event. Archiving a client closes (does not delete) their open tasks only after confirmation. Archived clients are excluded from automation.

---
## 3. Policy Management

**Purpose:** Record each policy, its premium schedule, riders, beneficiaries and advisor-recorded status.
**Users:** Advisor.

**Features**
| ID | Requirement | Pri |
|---|---|---|
| FR-POL-001 | Register, view, edit, archive policies; a client may have many (BR-POL-01). | M |
| FR-POL-002 | Record owner (client), insured (client or free text), payor, riders, beneficiaries (name, relationship, percentage). | M |
| FR-POL-003 | Premium schedule generated from mode and issue date; each installment has due date, amount, status. | M |
| FR-POL-004 | Record a premium payment (date, amount, method, reference); installment status updates. | M |
| FR-POL-005 | Advisor-recorded status with change history and mandatory reason for sensitive transitions (BR-POL-03). | M |
| FR-POL-006 | Policy anniversary date derived from issue date. | M |
| FR-POL-007 | Attach reference notes and document links (no file storage in v1). | C |
| FR-POL-008 | Product catalog (editable in Settings) or free text (Q5). | S |
| FR-POL-009 | Policy detail shows total premiums paid, next due, days to due, coverage summary. | S |

**Input fields**
| Field | Type | Required | Rule |
|---|---|---|---|
| Policy number | text | Yes | Alphanumeric/hyphen, 5–20 chars; unique per advisor |
| Owner (client) | link | Yes | Must be an existing client (not archived) |
| Insured | link/text | Yes (defaults to owner) | |
| Product name | catalog/text | Yes | ≤ 100 chars |
| Product type | enum | Yes | Life Insurance, Health, Investment-Linked, Education, Other |
| Issue date | date | Yes for In Force | Not in future for In Force; ≥ application date |
| Application date | date | No | ≤ issue date |
| Plan/policy term, Pay term (years) | number | No | 1–100 |
| Sum assured / coverage | money | No | ≥ 0 |
| Premium amount | money | Yes | > 0, 2 decimals |
| Premium mode | enum | Yes | Monthly / Quarterly / Semi-Annual / Annual |
| Next due date | date | Auto/Yes | Derived; editable with reason |
| Payment method | enum | No | Credit card, Auto-debit, Bank, Over-the-counter, Other |
| Riders | list | No | name, premium |
| Beneficiaries | list | No | Sum of percentages = 100% per class (primary/contingent) when provided |
| Commission-related fields | | W | Out of v1 |
| Status | enum | Yes | See below |

**Output information:** policy summary, schedule table, payment history, status history, linked tasks/emails.
**Actions:** Register, edit, record payment, change status, add rider/beneficiary, create review/after-sales/task, archive.
**Statuses (advisor-recorded):** Pending (submitted, not issued) · In Force · Premium Overdue (auto-derived flag, see BR-PRM) · Lapsed (manual only) · Reinstated · Surrendered · Matured · Cancelled · Declined.
**Search & filters:** policy number, client name, product, type, status, mode, due date range, issue year, has rider, anniversary month.
**Relationships:** N→1 client (owner), 1→N premium installments, 1→N reviews/deliveries/after-sales/tasks.
**Expected behavior:** Registering a policy creates the schedule, the anniversary event, a delivery record (if Pending/new), and the after-sales sequence if enabled (Settings). Changing mode regenerates **future** installments only.

---
## 4. Birthdays & Anniversaries

**Purpose:** Surface and act on upcoming birthdays and policy anniversaries.
**Users:** Advisor; System Scheduler.

| ID | Requirement | Pri |
|---|---|---|
| FR-BDA-001 | List and calendar views of birthdays and policy anniversaries; ranges: Today, Next 7, Next 30, Month picker. | M |
| FR-BDA-002 | Each item shows client, age turning or anniversary year, policy (for anniversaries), days away, greeting status. | M |
| FR-BDA-003 | Actions: Prepare greeting (creates a draft from template), Mark as greeted manually (e.g. by call), Snooze, Skip this year. | M |
| FR-BDA-004 | Select multiple items and prepare greetings in bulk (Workflow M). | S |
| FR-BDA-005 | Leap-day (Feb 29) births are observed on Feb 28 in non-leap years (BR-BDA-03). | M |
| FR-BDA-006 | Automation can prepare drafts N days ahead (default 3), always requiring approval (AUT-01/02). | M |

**Input fields:** date range, greeting template, personalization overrides, scheduled send date.
**Output information:** event list with greeting status.
**Validation:** Cannot prepare a greeting for a client with email opt-out or without a valid email (offer "create call task" instead).
**Statuses (per event-year):** Upcoming · Draft prepared · Approved/Scheduled · Sent · Greeted manually · Skipped · Snoozed.
**Search & filters:** date range, type (birthday/anniversary), status, tag, product type, age milestones (e.g. 18/21/50/60).
**Relationships:** Client, Policy, Email Center (drafts), Tasks.
**Expected behavior:** An event exists for each (subject, calendar year) once; status is per year. Sending or marking greeted removes it from "Needs action."

---
## 5. Anticipated Lapses

**Purpose:** Early warning for policies whose premiums are unpaid, so the advisor can intervene. This module **flags risk only**; it never declares lapse.
**Users:** Advisor; System Scheduler.

| ID | Requirement | Pri |
|---|---|---|
| FR-LAP-001 | Show policies meeting the risk levels in BR-LAP-02 with days overdue, amount due, grace days remaining (if configured), and last contact. | M |
| FR-LAP-002 | Risk levels: Watch, Anticipated Lapse (≥ 5 days past due, configurable), Critical (grace period ending soon). | M |
| FR-LAP-003 | Actions: Log contact attempt, Create follow-up task, Prepare reminder email, Record payment, Mark "Client intends to pay on <date>", Dismiss flag with reason, Mark policy Lapsed (manual, confirmed). | M |
| FR-LAP-004 | Recording a payment clears the flag automatically (BR-LAP-05). | M |
| FR-LAP-005 | Contact-attempt log (date, channel, outcome, promised date). | M |
| FR-LAP-006 | Sort by risk, days overdue, amount, client; export list. | S |
| FR-LAP-007 | Summary bar: count and total ₱ at risk by level. | S |

**Inputs:** contact outcome, promised payment date, dismissal reason, lapse confirmation (typed reason + checkbox "I confirm this is an official lapse").
**Validation:** Promised date ≥ today and ≤ grace end if known. Dismissal and lapse require a reason (≥ 5 chars).
**Statuses (flag):** Active · Promised · Contacted · Dismissed · Resolved (paid) · Converted to Lapsed (advisor-confirmed).
**Filters:** risk level, product type, days overdue range, amount, mode, contacted/not contacted.
**Relationships:** Policy premium schedule, Client, Tasks, Email Center.
**Expected behavior:** Scan runs daily (AUT-03). A flag never silently changes the policy's recorded status. "Premium Overdue" is an informational derived state only.

---
## 6. Policy Review

**Purpose:** Plan, perform and document periodic coverage reviews.
**Users:** Advisor; System Scheduler.

| ID | Requirement | Pri |
|---|---|---|
| FR-REV-001 | Create review for a client (optionally for specific policies) with scheduled date/time, type (Annual, Life event, Needs-based, Ad hoc), location/mode. | M |
| FR-REV-002 | Review checklist (default editable template): coverage adequacy, beneficiaries, contact details, premium affordability, riders, investment fund allocation, goals update. | S |
| FR-REV-003 | Record outcomes: notes, recommendations, follow-up actions, next review date; optionally create an opportunity or tasks. | M |
| FR-REV-004 | Auto-suggest reviews: clients with an In Force policy and no review in the last N months (default 12). | S |
| FR-REV-005 | Reschedule and cancel with reason; overdue reviews highlighted. | M |
| FR-REV-006 | Calendar and list views. | S |

**Inputs:** client, policies, date/time (≥ now when scheduling), type, mode (in person/phone/video), agenda, checklist, outcome notes, next review date (> review date).
**Statuses:** Suggested · Scheduled · Completed · Rescheduled · Cancelled · Missed (date passed, not completed).
**Filters:** status, date range, client, review type, "due for review."
**Relationships:** Client, Policy, Tasks (reminders), Opportunities (created from findings), Email Center (invitation/summary drafts).
**Expected behavior:** Scheduling creates a reminder task (default 1 day before). Completing a review sets client "last reviewed" and proposes the next review date.

---
