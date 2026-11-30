# Nonfunctional Requirements, Data Requirements, Acceptance Criteria

---
## Part 1: Nonfunctional Requirements

### Security (NFR-SEC)
| ID | Requirement | Pri |
|---|---|---|
| NFR-SEC-01 | All traffic over HTTPS (TLS 1.2+); HSTS enabled. | M |
| NFR-SEC-02 | Authentication via Laravel Sanctum (SPA cookie or token); sessions expire after [8 h] inactivity ([30 days] with "keep me signed in", on trusted device). | M |
| NFR-SEC-03 | Passwords: ≥ 12 characters, checked against common-password list, stored with bcrypt/argon2. | M |
| NFR-SEC-04 | Login rate limiting (5 attempts / 15 min), generic error messages, lockout and audit of failures. | M |
| NFR-SEC-05 | Optional TOTP two-factor authentication. | S |
| NFR-SEC-06 | Authorization: every query is scoped by `advisor_id`; server-side policy checks on each endpoint (prevents cross-tenant access when multiple advisors are added). | M |
| NFR-SEC-07 | Input validation and output encoding to prevent XSS/injection (including NoSQL operator injection); CSRF protection for cookie auth; HTML in email templates sanitized. | M |
| NFR-SEC-08 | Secrets (DB URI, mail keys) only in environment config, never in source control or the frontend bundle. | M |
| NFR-SEC-09 | Sensitive fields (e.g. income band, beneficiary details, notes) encrypted at the field level or covered by storage encryption; at minimum encryption at rest. | S |
| NFR-SEC-10 | Security headers (CSP, X-Frame-Options, Referrer-Policy); dependency vulnerability scanning on each release. | S |
| NFR-SEC-11 | Audit log is append-only and not editable from the UI. | M |
| NFR-SEC-12 | File upload (import only): type/size check, parsed in an isolated process, discarded after commit or 24 h. | M |

### Performance (NFR-PERF)
| ID | Requirement |
|---|---|
| NFR-PERF-01 | Dashboard renders in ≤ 2 s (p95) at 1,000 clients / 3,000 policies / 10,000 tasks. |
| NFR-PERF-02 | List pages respond in ≤ 1 s (p95); search-as-you-type in ≤ 500 ms. |
| NFR-PERF-03 | Create/update operations complete in ≤ 1 s (p95). |
| NFR-PERF-04 | Daily automation scan completes in ≤ 5 minutes at the sizing above. |
| NFR-PERF-05 | Import of 5,000 rows completes in ≤ 3 minutes (background job with progress). |
| NFR-PERF-06 | Initial frontend load ≤ 3 s on a 10 Mbps connection (route-based code splitting). |
| NFR-PERF-07 | Required indexes: `advisor_id` + (`status`, `due_date`, `birth_month_day`, `policy_number`, `email`, `mobile`, `name_search`). |

### Usability (NFR-USE)
| ID | Requirement |
|---|---|
| NFR-USE-01 | Every common action is reachable within 3 clicks from the dashboard. |
| NFR-USE-02 | Consistent patterns: same table, filter bar, form, confirmation dialog across modules. |
| NFR-USE-03 | Clear feedback (success/error toasts), inline validation messages in plain English, no technical errors shown. |
| NFR-USE-04 | Confirmation and undo (≥ 10 s) for destructive actions where feasible. |
| NFR-USE-05 | Empty and loading states on every list and chart. |
| NFR-USE-06 | Keyboard shortcuts for search (Ctrl/Cmd+K) and Quick Add. |
| NFR-USE-07 | A first-time user can register a client and a policy within 5 minutes without instructions. |

### Responsiveness (NFR-RSP)
| ID | Requirement |
|---|---|
| NFR-RSP-01 | Fully usable from 360 px (phone) to 1920 px (desktop); no horizontal page scroll. |
| NFR-RSP-02 | Tables collapse to cards or support horizontal scroll inside the table on small screens. |
| NFR-RSP-03 | Touch targets ≥ 44 px on touch devices; Kanban supports touch drag and the move menu. |
| NFR-RSP-04 | Supported browsers: latest two versions of Chrome, Edge, Safari, Firefox. |

### Maintainability (NFR-MNT)
| ID | Requirement |
|---|---|
| NFR-MNT-01 | Layered backend (routes → controllers → services → repositories/models); business rules live in services, not controllers or UI. |
| NFR-MNT-02 | Frontend uses a service layer for all data access, so the API client is the only integration point. |
| NFR-MNT-03 | Typed API contract (OpenAPI) kept in sync; shared validation rules documented once. |
| NFR-MNT-04 | Automated tests: unit tests for all BR-* rules; feature/API tests for each module; critical-path end-to-end tests; target ≥ 80% coverage on rule services. |
| NFR-MNT-05 | Linting/formatting enforced; CI run on every commit; semantic versioned releases and a changelog. |
| NFR-MNT-06 | Configuration for thresholds in database/settings, not hard-coded. |
| NFR-MNT-07 | README and runbook: setup, env variables, scheduler, queue, backup/restore. |

### Scalability (NFR-SCL)
| ID | Requirement |
|---|---|
| NFR-SCL-01 | Data model supports multiple advisors via `advisor_id` on every record and scoped queries; no global singletons. |
| NFR-SCL-02 | Sizing target v1: 1 advisor, 2,000 clients, 6,000 policies, 50,000 tasks, 100,000 audit entries; design headroom ×10. |
| NFR-SCL-03 | Long-running work (imports, bulk email, automation, reports) runs on the queue, not in web requests. |
| NFR-SCL-04 | Pagination (server-side) for all lists; no unbounded queries. |
| NFR-SCL-05 | Stateless API enabling a second app server later; scheduler runs on a single node (lock) to avoid duplicate runs. |

### Data integrity (NFR-INT)
| ID | Requirement |
|---|---|
| NFR-INT-01 | Server-side validation is authoritative; the client-side is convenience only. |
| NFR-INT-02 | Unique indexes enforce: policy number per advisor; automation subject key; email message idempotency key. |
| NFR-INT-03 | Multi-document changes (e.g. import commit, payment + flag clear, merge) use transactions (Atlas replica set). |
| NFR-INT-04 | Referential integrity enforced in the service layer: no orphan policies/tasks/emails; archiving cascades follow the defined rules. |
| NFR-INT-05 | Money stored as integer centavos; dates as date-only values (no timezone drift); timestamps in UTC, displayed in Asia/Manila. |
| NFR-INT-06 | Optimistic concurrency (version field) prevents silent overwrites from two tabs. |
| NFR-INT-07 | Soft delete with 30-day restore window; permanent purge is explicit and audited. |

### Backup and recovery (NFR-BCK)
| ID | Requirement |
|---|---|
| NFR-BCK-01 | Automated daily database backups, retained ≥ 30 days (Atlas backup or `mongodump` to off-site storage); weekly copy retained ≥ 12 weeks. |
| NFR-BCK-02 | Recovery Point Objective ≤ 24 h; Recovery Time Objective ≤ 4 h. |
| NFR-BCK-03 | Restore tested at least quarterly, and before go-live. |
| NFR-BCK-04 | User-triggered full export (JSON/Excel) is always available. |
| NFR-BCK-05 | Backups encrypted; access restricted; failure alerts (AUT-12). |
| NFR-BCK-06 | Import batches individually reversible (BR-IMP-08). |

### Privacy (NFR-PRV)
| ID | Requirement |
|---|---|
| NFR-PRV-01 | Collect only fields needed for the listed features; sensitive fields optional. |
| NFR-PRV-02 | Designed to support obligations under the Philippine Data Privacy Act of 2012 (RA 10173): purpose limitation, access, correction, retention and secure disposal. This is not legal advice; compliance responsibility rests with the advisor (open question Q3). |
| NFR-PRV-03 | Per-client email opt-out and "do not contact" flag honored by every automation (BR-EML-05). |
| NFR-PRV-04 | Retention setting: archived data purged after a configurable period (default: advisor decides; no automatic purge in v1). |
| NFR-PRV-05 | Data export and deletion of an individual client's data on request (hard delete including emails, notes, with audit record of the deletion event only). |
| NFR-PRV-06 | No third-party analytics/tracking scripts; email provider is the only external data processor and must be identified in Settings → About. |
| NFR-PRV-07 | Logs must not contain full personal data (mask emails/phones, no message bodies). |
| NFR-PRV-08 | Non-production environments use synthetic data, never real client data. |

### Accessibility (NFR-ACC)
| ID | Requirement |
|---|---|
| NFR-ACC-01 | Target WCAG 2.1 AA. |
| NFR-ACC-02 | Full keyboard operability; visible focus; logical tab order; Kanban has a non-drag alternative. |
| NFR-ACC-03 | Color contrast ≥ 4.5:1 for text and ≥ 3:1 for UI/graphics; status never conveyed by color alone (icon + label). |
| NFR-ACC-04 | Labeled form controls, programmatic error association, ARIA roles for dialogs/menus/tabs, live regions for toasts. |
| NFR-ACC-05 | Each chart has a table alternative and text summary. |
| NFR-ACC-06 | Respect reduced-motion preference; zoom to 200% without loss of function. |

### Reliability and operations (NFR-OPS)
| ID | Requirement |
|---|---|
| NFR-OPS-01 | Availability target 99% monthly (single VPS; planned maintenance outside business hours). |
| NFR-OPS-02 | Centralized error logging and alerting (e.g. Sentry free tier); health-check endpoint. |
| NFR-OPS-03 | Queue failures are visible to the advisor (failed jobs) and retried with backoff. |
| NFR-OPS-04 | Graceful degradation: if email provider is down, messages stay Queued; app remains usable. |

---
## Part 2: Data Requirements

All entities include: `id`, `advisor_id`, `created_at`, `updated_at`, `created_by`, `version`, `deleted_at` (soft delete where noted). Physical schema (collections, embedding vs. referencing, indexes) is designed in Phase 3.

### 2.1 Entity catalog

| Entity | Purpose | Key attributes (beyond common) | Validation highlights |
|---|---|---|---|
| **Advisor (User)** | Account owner | name, email, password_hash, agent_code, phone, signature, timezone, twofactor, preferences | Unique email; password policy |
| **Client** | Person (prospect/client) | names, sex, civil_status, birth_date, phones[], emails[], address, occupation, employer, status, sub_status, source, referred_by, tags[], client_since, last_contacted_at, opt_out_email, preferred_name | One of phone/email; birth date past; normalized phone |
| **ClientRelationship** | Family/links | client_id, related_client_id, relationship_type | No self-link; no duplicates |
| **Note** | Free notes | client_id (or policy_id), body, pinned | ≤ 2,000 chars |
| **Policy** | Insurance contract record | policy_number, owner_id, insured (id/text), payor, product_name, product_type, status, issue_date, application_date, term, pay_term, sum_assured, premium, mode, payment_method, next_due_date, riders[], beneficiaries[], status_history[], grace_override | Unique number; beneficiary 100%; transitions per BR-POL-03 |
| **PremiumInstallment** | Scheduled payment | policy_id, due_date, amount, status, paid_amount, paid_on, reference, method | Unique (policy, due_date); paid_amount ≥ 0; paid_on not in future |
| **Opportunity** | Pipeline item | client_id, title, product_interest, expected_ape, probability, stage, expected_close, stage_history[], lost_reason, policy_id, application_id | APE > 0 from Proposal; reason for Lost |
| **Application** | New-business application | client_id, opportunity_id, product, premium, mode, application_date, submission_date, status, requirements[] (name, status, due), underwriting_notes, policy_id | Dates in order |
| **PolicyReview** | Review meeting | client_id, policy_ids[], type, scheduled_at, mode, status, checklist[], notes, recommendations, next_review_date | Scheduled ≥ now; next > review |
| **PolicyDelivery** | Contract delivery | policy_id, status, received_on, scheduled_on, delivered_on, method, recipient, checklist[], free_look_end, attempts[] | delivered ≥ issue |
| **AfterSalesItem** | Touchpoint or request | kind, client_id, policy_id, type, description, priority, status, due_date, reference_no, requirements[], outcome | Outcome on close |
| **Task** | To-do | title, description, due_date, due_time, priority, category, status, completed_at, links{client, policy, opportunity, review, delivery, aftersales}, source, rule_key, subject_key, reminder_offset, recurrence | Title 3–120; unique subject_key (automation) |
| **ContactLog** | Contact attempts | client_id, policy_id, channel, outcome, promised_date, occurred_at, note | Channel enum |
| **LapseFlag** | Risk flag per installment | policy_id, installment_id, level, status, promised_date, dismissed_reason, resolved_at, converted_by | One active per installment |
| **BirthdayAnniversaryEvent** | Per-year event state | subject_type, subject_id, year, event_date, status | Unique (subject, year) |
| **EmailTemplate** | Template | name, category, subject, body, merge_fields[], active | ≤ lengths; valid fields |
| **EmailMessage** | Draft/outbox/sent | client_id, to, subject, body_rendered, template_id, status, approval{by, at}, scheduled_at, sent_at, provider_id, error, source, subject_key, idempotency_key, batch_id | Valid email; status transitions; unique idempotency key |
| **EmailBatch** | Bulk preparation | selection criteria, count, created_at, summary | |
| **AutomationRule** | Config | key, enabled, offset_days, template_id, approval_mode, params | Auto-send not allowed for lapse rules |
| **AutomationRun** | Run log | rule_key, run_date, subject_key, outcome, reason, dry_run | **Unique (rule_key, subject_key)** for created outcomes |
| **Notification** | In-app alerts | type, title, body, link, read_at | |
| **ImportBatch / ImportRow** | Import tracking | entity, filename, mapping, options, counts, status, rolled_back_at; rows: raw, status, errors, target_id | |
| **AuditLog** | Append-only history | actor, action, entity, entity_id, before, after, ip, at | Immutable |
| **Setting** | Config | key, value (thresholds, targets, stages, tags, product catalog, notification prefs) | Range validation |
| **Target** | Production goals | period, ape_target, policy_count_target | ≥ 0 |
| **ReportPreset** | Saved reports | name, type, params | |

### 2.2 Key relationships
- Advisor 1—N all entities.
- Client 1—N Policy (owner); Client 1—N Opportunity, Application, PolicyReview, AfterSalesItem, Task, EmailMessage, Note, ContactLog.
- Client N—N Client via ClientRelationship.
- Policy 1—N PremiumInstallment; 1—1 PolicyDelivery (per issuance); 1—N AfterSalesItem, Task.
- PremiumInstallment 1—0..1 LapseFlag (active).
- Opportunity 1—0..1 Application; Application 0..1—1 Policy on issuance.
- AutomationRule 1—N AutomationRun; AutomationRun 1—0..1 (Task | EmailMessage | LapseFlag).
- EmailTemplate 1—N EmailMessage.

### 2.3 Cross-entity validation rules
1. Policy owner must be a non-archived client.
2. Installment `due_date` ≥ policy `issue_date`.
3. Opportunity stage ≥ Proposal requires APE > 0.
4. Won opportunity requires a linked In Force policy.
5. EmailMessage in status Approved or later requires all merge fields resolved.
6. Unique: (advisor, policy_number), (advisor, rule_key, subject_key), (advisor, subject_type, subject_id, year) for events, email idempotency key.
7. Phone stored E.164; email lowercase; names trimmed and collapsed spaces.

### 2.4 Reference data (configurable lists)
Product types · Premium modes · Payment methods · Client sources · Tags · Task categories · Service-request types · Review types · Pipeline stages & probabilities · Lost reasons · Requirement checklist items · Contact channels/outcomes.

### 2.5 Data volumes and retention (v1 sizing)
~2,000 clients, ~6,000 policies, ~70,000 installments (cumulative), ~50,000 tasks, ~20,000 emails/year, audit retention ≥ 2 years.

---
## Part 3: Acceptance Criteria

Format: **Given / When / Then**. Each module's list must pass in UAT. IDs trace to requirements.

### Cross-cutting
- **AC-X-01** (FR-X-004) Given a form with invalid input, when the advisor submits, then no data is saved, each invalid field shows a specific message, and entered values remain.
- **AC-X-02** (FR-X-002) Given an archived record, when restored within 30 days, then all its relationships and history are intact.
- **AC-X-03** (FR-X-005) Given any create/update/delete/status change, then an audit entry with actor, time, and before/after exists.
- **AC-X-04** (FR-X-009) Given a premium of 12500.50, then it displays as ₱12,500.50 and is stored as 1250050 centavos.

### Dashboard
- **AC-DSH-01** Given known data, then each KPI equals the count in its linked list with the same filter.
- **AC-DSH-02** Given a task is completed on the dashboard, then it disappears from Today's/Overdue panels and appears in Recent Activities within 5 seconds.
- **AC-DSH-03** Given 1,000 clients and 3,000 policies, then the dashboard loads in ≤ 2 s (p95).

### Client Management
- **AC-CLI-01** Given a new client with valid data, when saved, then they appear in the list, search finds them by name/phone/email, and their next birthday is computed.
- **AC-CLI-02** Given an existing mobile number, when creating another client with the same number, then a duplicate warning shows the existing record.
- **AC-CLI-03** Given a client with an In Force policy, when archiving, then the action is blocked or requires confirmation per BR-POL-05.
- **AC-CLI-04** Given a Prospect whose policy becomes In Force, then the system prompts conversion and sets `client_since` on confirm.

### Policy Management
- **AC-POL-01** Given a duplicate policy number, when registering, then it is blocked with a link to the existing policy.
- **AC-POL-02** Given beneficiaries totaling 90%, when saving, then validation fails.
- **AC-POL-03** Given a Monthly policy issued on 2026-01-15, then installments are due on the 15th of each month; changing mode regenerates only future installments.
- **AC-POL-04** Given an In Force policy, when changed to Lapsed, then a reason and typed confirmation are required and a status-history entry is recorded.
- **AC-POL-05** Given a client with 3 policies, then the client profile shows 3 policies and the correct total annual premium (In Force only).

### Birthdays & Anniversaries
- **AC-BDA-01** Given a client born Feb 29, then in a non-leap year the birthday appears on Feb 28.
- **AC-BDA-02** Given birthday in 3 days and a valid email, then exactly one task and one draft exist after the scan, and re-running the scan creates none.
- **AC-BDA-03** Given an opted-out client, then no draft is created and a call task is created instead.
- **AC-BDA-04** Given a skipped event, then it does not reappear for that year.

### Anticipated Lapses
- **AC-LAP-01** Given an installment unpaid 5 days after due, then the policy appears as Anticipated Lapse; at 4 days it does not (Watch only if within the pre-due window).
- **AC-LAP-02** Given any overdue duration including beyond the grace period, then the policy status remains In Force until the advisor marks it Lapsed.
- **AC-LAP-03** Given payment is recorded for the installment, then the flag clears, open lapse tasks are cancelled, and unsent lapse drafts are cancelled.
- **AC-LAP-04** Given a promised payment date in the future, then no new reminders are created until that date passes.
- **AC-LAP-05** Given the advisor marks Lapsed, then a typed reason and confirmation are required and the action is audited.

### Policy Review
- **AC-REV-01** Given a client with an In Force policy and no review in 12 months, then a suggestion task exists once per cycle.
- **AC-REV-02** Given a review scheduled in the past, then it is rejected with a message.
- **AC-REV-03** Given a completed review, then the next review date = completion date + interval and is shown on the client.

### Policy Delivery
- **AC-DLV-01** Given a newly registered In Force policy, then a delivery record and task are created; a historical policy (issued > 90 days ago) creates a Delivered (historical) record with no tasks.
- **AC-DLV-02** Given a delivered date before the issue date, then validation fails.
- **AC-DLV-03** Given marking Delivered, then the After Sales sequence is created (if enabled) with correct due dates.

### After Sales
- **AC-ASL-01** Given a new request without a due date, then it cannot be saved.
- **AC-ASL-02** Given closing a request without an outcome note, then validation fails.
- **AC-ASL-03** Given a request idle for 14 days, then it is flagged Stale (no status change).

### New Business
- **AC-NBU-01** Given a new prospect, then a Client record (Prospect) and a Lead-stage opportunity exist.
- **AC-NBU-02** Given an application with missing requirements, then follow-up tasks exist per missing item.
- **AC-NBU-03** Given Issued status, then the advisor is prompted to register the policy (prefilled), and on confirm the prospect becomes a client.

### Sales Pipeline
- **AC-PIP-01** Given a card dragged to Proposal without APE, then the move is rejected with a prompt for the missing fields and the card returns.
- **AC-PIP-02** Given any stage move, then history records from/to/time and column totals update.
- **AC-PIP-03** Given Lost, then a reason is required; given Won, then a linked In Force policy is required.
- **AC-PIP-04** Given keyboard-only use, then a card can be moved via the Move menu.

### Task Management
- **AC-TSK-01** Given a task with due date yesterday and Pending, then it appears under Overdue.
- **AC-TSK-02** Given a recurring task completed, then the next occurrence is created with the correct date.
- **AC-TSK-03** Given a premium is paid, then related open automated tasks are Cancelled: Resolved, not deleted.
- **AC-TSK-04** Given the automation re-runs, then no duplicate tasks are created.

### Email Center
- **AC-EML-01** Given any draft, then it cannot be sent until approved, and editing an approved draft returns it to Pending Approval.
- **AC-EML-02** Given 50 selected clients including 3 opted out and 2 invalid emails, then 45 messages are prepared, 5 are excluded with reasons.
- **AC-EML-03** Given an unresolved merge field, then approval is blocked and the missing field is shown.
- **AC-EML-04** Given the test environment, then no email is delivered externally (sink only).
- **AC-EML-05** Given a provider failure, then the message is retried up to 3 times then marked Failed, with the advisor notified.
- **AC-EML-06** Given a lapse-reminder rule, then the auto-send option is unavailable.
- **AC-EML-07** Given a default install, then every automation rule has approval required.

### Reports & Analytics
- **AC-RPT-01** Given 3 policies issued in March with APE ₱50,000, ₱30,000, ₱20,000, then the March production report shows APE ₱100,000 and 3 policies.
- **AC-RPT-02** Given the export action, then the file's totals equal the on-screen totals.
- **AC-RPT-03** Given a range with no data, then an empty state is shown (no errors).

### Settings
- **AC-SET-01** Given the lapse threshold is changed from 5 to 7, then the next scan applies 7 and the change is audited; existing flags are unchanged.
- **AC-SET-02** Given a password under 12 characters, then change is rejected with guidance.
- **AC-SET-03** Given the global pause is on, then no automation runs and a banner shows.

### Import
- **AC-IMP-01** Given a file with 100 rows (90 valid, 10 invalid), when committed, then 90 are created, 10 appear in a downloadable error report, and no emails/tasks for past events are generated.
- **AC-IMP-02** Given duplicates and the default option, then they are skipped and reported.
- **AC-IMP-03** Given a committed batch, when rolled back within 14 days with no dependent edits, then all rows from the batch are removed.
- **AC-IMP-04** Given a file > 10 MB or wrong type, then it is rejected with a clear message and no changes.

### Nonfunctional
- **AC-NFR-01** (SEC) Given user A's session, when requesting user B's record ID, then access is denied (403/404) and logged.
- **AC-NFR-02** (SEC) Given 5 failed logins, then further attempts are blocked for 15 minutes.
- **AC-NFR-03** (BCK) Given the latest backup, then a restore to a clean environment succeeds and record counts match.
- **AC-NFR-04** (ACC) Given an automated accessibility scan and manual keyboard test of the main flows, then no critical/serious violations remain.
- **AC-NFR-05** (RSP) Given a 360 px viewport, then all P0 workflows complete without horizontal page scroll.
- **AC-NFR-06** (PRV) Given a client data-deletion request, then all of that client's records and emails are removed and only an audit stub remains.
