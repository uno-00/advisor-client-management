# Functional Requirements, Part B (Modules 7–14)

Template per module: Purpose · Users · Features · Input fields · Output information · Actions · Validation rules · Statuses · Search & filters · Relationships · Expected behavior.

---
## 7. Policy Delivery

**Purpose:** Track every newly issued policy contract from issuance to confirmed receipt by the client.
**Users:** Advisor; System Scheduler.

| ID | Requirement | Pri |
|---|---|---|
| FR-DEL-001 | A delivery record is created when a policy is registered as newly issued (BR-DLV-01). | M |
| FR-DEL-002 | Record: issue date, received-by-advisor date, scheduled delivery date, delivery method (in person, courier, e-policy), delivered date, recipient, acknowledgement reference. | M |
| FR-DEL-003 | Delivery checklist: contract copy, explain key terms/riders, free-look period explained, beneficiary confirmation, payment method confirmed. | S |
| FR-DEL-004 | Free-look end date computed from delivered date and a configurable free-look period (Settings, default to be confirmed by advisor); countdown shown. | S |
| FR-DEL-005 | Overdue delivery highlight when issued > N days (default 7) ago and not delivered. | M |
| FR-DEL-006 | Completing delivery triggers the After Sales sequence (BR-ASL-01) and offers a thank-you email draft. | M |
| FR-DEL-007 | Failed/rescheduled delivery attempts logged with reason. | S |

**Inputs:** dates (delivered ≥ issue date, ≤ today), method, recipient name, notes, attachment reference (link).
**Statuses:** Awaiting Policy · Ready for Delivery · Scheduled · Delivered · Delivery Failed · Returned/Cancelled.
**Filters:** status, overdue, method, date range, client, product.
**Relationships:** Policy (1:1 per issuance), Client, Tasks, After Sales, Email Center.
**Expected behavior:** Marking Delivered requires a delivered date; the system records but does not verify acknowledgement.

---
## 8. After Sales

**Purpose:** Manage post-issuance client care and service requests.
**Users:** Advisor; System Scheduler.

| ID | Requirement | Pri |
|---|---|---|
| FR-ASL-001 | Two item kinds: **Scheduled care touchpoints** (generated) and **Service requests** (created by advisor). | M |
| FR-ASL-002 | Default care sequence after delivery (editable in Settings): thank-you (day 0), check-in call (day 7), 30-day review of understanding, 90-day check-in, first-anniversary greeting. | S |
| FR-ASL-003 | Service request types: Change of address/contact, Beneficiary change, Mode/payment-method change, Reinstatement request, Fund switch, Withdrawal/loan, Claim assistance, Policy copy request, Other. | M |
| FR-ASL-004 | Request record: client, policy, type, description, date received, priority, due date, requirements checklist, submission reference, outcome. | M |
| FR-ASL-005 | Status tracking with notes and a timeline; client updates via email draft. | M |
| FR-ASL-006 | Overdue and "waiting on client / waiting on company" indicators. | S |

**Inputs:** type (required), client (required), policy (required for policy-specific types), description (≤ 1,000), priority, due date (≥ received date), checklist items, reference number (≤ 40).
**Statuses:** Open · In Progress · Waiting on Client · Submitted · Waiting on Company · Completed · Cancelled.
**Filters:** status, type, priority, overdue, client, policy, kind (touchpoint/request), date range.
**Relationships:** Client, Policy, Delivery (trigger), Tasks, Email Center.
**Expected behavior:** Each request auto-creates a task for its due date. Closing a request requires an outcome note. "Pending After Sales" KPI = items in Open/In Progress/Waiting states.

---
## 9. New Business

**Purpose:** Manage prospects and applications from first contact through submission and issuance.
**Users:** Advisor.

| ID | Requirement | Pri |
|---|---|---|
| FR-NBU-001 | Prospect list with source, interest, estimated premium, next action, last contact. | M |
| FR-NBU-002 | Prospect profile uses the Client record in Prospect status (no duplicate entity). | M |
| FR-NBU-003 | Applications: product, proposed premium, mode, application date, submission date, status, requirements checklist, underwriting notes. | M |
| FR-NBU-004 | Requirements checklist per application (ID copies, application form, medical exam/lab results, financial documents, initial premium, signatures) with received/missing status and per-item due date. | M |
| FR-NBU-005 | Convert prospect → client when the first policy is issued (BR-CLI-02) or manually with confirmation. | M |
| FR-NBU-006 | Mark a prospect Not Interested / Lost with reason; reopen allowed. | M |
| FR-NBU-007 | Every application links to exactly one opportunity (created automatically if missing). | M |

**Inputs:** prospect fields (Client fields minus policy-only), source, interest area, estimated annual premium (≥ 0), next follow-up date (≥ today), application fields as above.
**Statuses:**
- Prospect: New · Contacted · Qualified · Not Interested · Converted.
- Application: Draft · Requirements Pending · Submitted · Under Review · Additional Requirements · Approved · Issued · Declined · Withdrawn.
**Filters:** prospect status, source, follow-up due, application status, missing requirements, product, date range.
**Relationships:** Client, Opportunity (pipeline), Policy (on issuance), Tasks, Email Center.
**Expected behavior:** Application status "Issued" prompts policy registration prefilled from the application. Missing requirements generate follow-up tasks.

---
## 10. Sales Pipeline

**Purpose:** Visual, stage-based tracking of opportunities and expected production.
**Users:** Advisor.

| ID | Requirement | Pri |
|---|---|---|
| FR-PIP-001 | Kanban board with default stages: Lead → Contacted → Needs Analysis → Proposal → Application → Issued, plus closed outcomes Won and Lost. | M |
| FR-PIP-002 | Drag-and-drop between stages with keyboard-accessible alternative (move menu). | M |
| FR-PIP-003 | Card shows client, opportunity title, expected annual premium (APE), probability, next action date, age in stage. | M |
| FR-PIP-004 | Stage column totals (count and APE); weighted forecast by stage probability. | S |
| FR-PIP-005 | Stage change history with timestamps and optional note. | M |
| FR-PIP-006 | Moving to Lost requires a reason; reopening allowed. | M |
| FR-PIP-007 | Stages, probabilities and colors configurable in Settings (names editable; at least 3 stages). | C |
| FR-PIP-008 | Filter and sort by owner client, product interest, value, age, next action. | S |
| FR-PIP-009 | Moving to Issued prompts linking/registering the policy; stage rules in BR-PIP. | M |

**Inputs:** client (required), title (3–120), product interest, expected APE (> 0 for stages ≥ Proposal), expected close date (≥ created date), probability (0–100), notes, lost reason.
**Statuses:** open stages · Won · Lost.
**Filters:** stage, value range, close-date range, product, stale (no activity > N days).
**Relationships:** Client, Application, Policy, Tasks.
**Expected behavior:** Drag updates are optimistic with rollback on failure. Won = policy issued and linked.

---
## 11. Task Management

**Purpose:** Single list of everything the advisor must do, whether created manually or by automation.
**Users:** Advisor; System Scheduler.

| ID | Requirement | Pri |
|---|---|---|
| FR-TSK-001 | Create, edit, complete, reopen, delete tasks. | M |
| FR-TSK-002 | Views: List, Today, Overdue, Upcoming, Calendar, By Client; saved filters. | M |
| FR-TSK-003 | Task link to client, policy, opportunity, review, delivery, after-sales item, or none. | M |
| FR-TSK-004 | Priorities High/Medium/Low; categories (Follow-up, Policy Review, Delivery, After Sales, Lapse, Birthday/Anniversary, Meeting, Admin). | M |
| FR-TSK-005 | Due date and optional time; optional reminder (notification) offset. | M |
| FR-TSK-006 | Recurrence (daily/weekly/monthly/yearly) generating the next occurrence on completion. | S |
| FR-TSK-007 | Source label: Manual or Automation (with rule name); automated tasks can be bulk-dismissed. | M |
| FR-TSK-008 | Bulk complete, reschedule, reprioritize, delete. | S |
| FR-TSK-009 | Subtasks/checklist (≤ 20 items). | C |
| FR-TSK-010 | Completion note (optional) recorded to client timeline. | S |

**Inputs:** title (3–120, required), description (≤ 1,000), due date (required), time, priority, category, links, reminder, recurrence rule.
**Validation:** due date may be in the past only if status = Completed or flagged "backfilled." Recurrence end ≥ start.
**Statuses:** Pending · In Progress · Completed · Cancelled (Overdue is derived: Pending/In Progress with due date < today).
**Filters:** status, due range, priority, category, source, linked client, overdue.
**Relationships:** all modules create tasks; client timeline records completions.
**Expected behavior:** Completing sets `completed_at`. Reopening clears it. Duplicate automated tasks are prevented (BR-DUP).

---
## 12. Email Center

**Purpose:** Prepare, review, approve, send, and track emails, individually, in bulk and automated, with advisor approval by default.
**Users:** Advisor; System Scheduler; Email Provider.

| ID | Requirement | Pri |
|---|---|---|
| FR-EML-001 | Template library: Birthday, Policy Anniversary, Premium Reminder, Lapse Outreach, Policy Delivery Thank-You, Review Invitation, After-Sales Check-in, Holiday Greeting, Custom. | M |
| FR-EML-002 | Merge fields (e.g. `{{first_name}}`, `{{policy_number}}`, `{{due_date}}`, `{{amount_due}}`, `{{advisor_name}}`), with preview using a real record and a missing-field check. | M |
| FR-EML-003 | **Outbox with approval queue:** drafts → approved → sent (BR-EML-01..04). | M |
| FR-EML-004 | Compose to one client or multiple selected clients; each recipient gets an individual message (no shared To/CC list). | M |
| FR-EML-005 | Send test email to the advisor's own address. | M |
| FR-EML-006 | Schedule send date/time (Asia/Manila). | S |
| FR-EML-007 | Send log with status (Queued, Sent, Delivered, Bounced, Failed), provider response, timestamp. | M |
| FR-EML-008 | Respect client email opt-out and invalid/bounced addresses (BR-EML-05). | M |
| FR-EML-009 | Per-day sending limit (Settings, default 100) with queue throttling. | S |
| FR-EML-010 | Unsubscribe/opt-out link in non-transactional emails. | S |
| FR-EML-011 | Attachments: Won't (v1). | W |
| FR-EML-012 | Automation rules management (enable/disable, days-before, template, approval mode); see AUT-*. | M |
| FR-EML-013 | Dry-run mode: shows what an automation would prepare without creating drafts. | S |

**Inputs:** template (subject ≤ 150, body ≤ 20,000 chars, HTML-sanitized), recipients, schedule, approval action.
**Statuses (message):** Draft · Pending Approval · Approved · Scheduled · Queued · Sent · Delivered · Bounced · Failed · Cancelled · Rejected.
**Filters:** status, template, client, date range, source (manual/automation).
**Relationships:** Client, Policy, Birthdays & Anniversaries, Lapses, Reviews, Delivery, After Sales, Tasks.
**Expected behavior:** No message leaves the system without the Approved status unless the advisor explicitly enabled auto-send for a specific rule (BR-EML-02). Sent messages are immutable.

---
## 13. Reports & Analytics

**Purpose:** Measure production, persistency, activity and client base health.
**Users:** Advisor.

| ID | Requirement | Pri |
|---|---|---|
| FR-RPT-001 | Production report: APE and policy count by month/quarter/year vs target; by product type. | M |
| FR-RPT-002 | Pipeline report: stage counts, conversion rates stage→stage, average days in stage, win/loss reasons. | S |
| FR-RPT-003 | Persistency report: In Force vs Lapsed/Surrendered, by issue-year cohort. | S |
| FR-RPT-004 | Client base report: growth, by age band, by product, by source, top clients by premium. | S |
| FR-RPT-005 | Activity report: tasks completed, emails sent, reviews done, contacts logged. | S |
| FR-RPT-006 | Lapse report: flagged, recovered, lapsed (advisor-confirmed), ₱ recovered. | S |
| FR-RPT-007 | Date range and compare-to-previous-period; export to CSV/Excel and printable PDF. | M |
| FR-RPT-008 | Targets (monthly/annual APE) editable in Settings. | M |
| FR-RPT-009 | Saved report presets. | C |
| FR-RPT-010 | Optional monthly summary email to advisor (AUT-09). | C |

**Inputs:** date range, grouping, filters, target values (≥ 0).
**Validation:** start ≤ end; range ≤ 5 years.
**Expected behavior:** Figures are computed from source records, and each report states its definitions (e.g. "APE = annual premium of issued policies in period"). Reports are labeled with the independent-tool disclaimer.

---
## 14. Settings

**Purpose:** Configure profile, preferences, business thresholds, templates, automation and data tools.
**Users:** Advisor.

| ID | Requirement | Pri |
|---|---|---|
| FR-SET-001 | Profile: name, agent code, contact, signature block, photo. | M |
| FR-SET-002 | Account security: change password, sessions list/sign-out all, optional two-factor (TOTP). | M / S |
| FR-SET-003 | Preferences: timezone (default Asia/Manila), date format, currency (PHP), week start, theme. | S |
| FR-SET-004 | Business rules: anticipated-lapse threshold (default 5 days), grace period (default 31, pending Q2), delivery-overdue days, review interval, free-look period, stale-opportunity days. | M |
| FR-SET-005 | Notification preferences (in-app, daily digest email to self, time of day). | S |
| FR-SET-006 | Automation rules: enable/disable, offsets, approval mode, daily send limit. | M |
| FR-SET-007 | Email: sender name, reply-to, provider configuration status, test connection. | M |
| FR-SET-008 | Pipeline stages and probabilities; product catalog; task categories; tags; lost-reason list. | S |
| FR-SET-009 | Data tools: Excel import wizard, export all data, backup status, archive/restore view. | M |
| FR-SET-010 | Audit log viewer (read-only, filterable). | S |
| FR-SET-011 | About/disclaimer page: independent-tool statement, version. | M |

**Validation:** thresholds are integers within sensible ranges (e.g. lapse threshold 1–60 days); signature ≤ 1,000 chars; password policy per NFR-SEC.
**Expected behavior:** Changes to thresholds apply to the next scan and are logged in the audit trail; they do not rewrite historical flags.

---
