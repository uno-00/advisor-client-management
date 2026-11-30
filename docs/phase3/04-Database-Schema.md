# 4. Database Design (MongoDB Atlas) and Document Relationships

## 4.1 Conventions

| Topic | Convention |
|---|---|
| IDs | `_id` is `ObjectId`; references are `ObjectId`, named `<thing>_id`. API exposes them as 24-char hex strings. |
| Tenant | Every document except `users` has `advisor_id` (ObjectId → users). **Every index starts with `advisor_id`** (except unique keys on `users`). |
| Money | Integer centavos (`*_cents`, type `long`). |
| Business dates | String `YYYY-MM-DD` (Asia/Manila calendar date). Month-day helper `*_md` = `MM-DD` for birthdays/anniversaries. |
| Timestamps | `created_at`, `updated_at`, `archived_at` (soft delete) as UTC `Date`. |
| Common fields | `advisor_id`, `created_at`, `updated_at`, `created_by` (ObjectId), `version` (int, starts 1), `archived_at` (nullable). Listed below only when special. |
| Enums | lower_snake_case strings, validated by Laravel rules **and** collection `$jsonSchema` validators (action `error`, level `moderate`). |
| Embedding vs reference | Embed small, owned, bounded arrays that are always read with the parent (phones, riders, beneficiaries, stage history). Reference anything unbounded or queried independently. |
| Text search | Normalized lowercase `search` field (name, phones, emails, policy numbers) with a regular index and prefix queries, plus an Atlas Search index as an optional upgrade. |

Required (R) / Optional (O) are marked in each table. "Idx" lists indexes; all begin with `advisor_id` unless stated.

## 4.2 Document relationship diagram

```mermaid
erDiagram
  users ||--o{ clients : owns
  users ||--o{ settings : has
  clients ||--o{ policies : "owner_id"
  clients ||--o| prospects : "client_id"
  clients ||--o{ opportunities : "client_id"
  clients ||--o{ tasks : "links.client_id"
  clients ||--o{ greetings : "client_id"
  clients ||--o{ policy_reviews : "client_id"
  clients ||--o{ after_sales_items : "client_id"
  clients ||--o{ activities : "client_id"
  clients ||--o{ email_logs : "client_id"
  policies ||--o{ premium_installments : "policy_id"
  policies ||--o| policy_deliveries : "policy_id"
  policies ||--o{ after_sales_items : "policy_id"
  policies ||--o{ greetings : "anniversary"
  prospects ||--o{ opportunities : "prospect_id"
  opportunities ||--o| policies : "policy_id (when won)"
  email_templates ||--o{ email_logs : "template_id"
  automation_rules ||--o{ automation_logs : "rule_key"
  automation_logs }o--o| tasks : "output"
  automation_logs }o--o| email_logs : "output"
  import_jobs ||--o{ import_rows : "import_job_id"
  import_jobs ||--o{ clients : "source_import_job_id"
  import_jobs ||--o{ policies : "source_import_job_id"
  users ||--o{ notifications : receives
  users ||--o{ audit_logs : "actor_id"
```

Reference summary (parent ← child): `clients ← policies.owner_id`, `policies ← premium_installments.policy_id`, `policies ← policy_deliveries.policy_id`, `clients ← prospects.client_id`, `prospects ← opportunities.prospect_id`, `opportunities → policies.policy_id`, `clients ← tasks.links.client_id`.

## 4.3 Collections

The 17 collections you specified plus 4 supporting collections required by the Phase 2 data model (`premium_installments`, `after_sales_items`, `import_rows`, `audit_logs`). Mapping of Phase 2 entities: *BirthdayAnniversaryEvent → `greetings`*, *Note / ContactLog / timeline → `activities`*, *Application → embedded in `opportunities`*, *LapseFlag → embedded in `premium_installments.lapse`*, *Target / ReportPreset / tags / catalogs → `settings`*, *EmailBatch → `email_logs.batch_id`*.

---
### 4.3.1 `users`  (advisors; future team members)
| Field | Type | Req | Notes / validation |
|---|---|---|---|
| name | string | R | 2–80 |
| email | string | R | lowercase, RFC valid, **unique** |
| password | string | R | bcrypt/argon2 hash; never returned |
| role | string | R | `advisor` (v1); future `admin`, `assistant` |
| agent_code | string | O | ≤ 20 |
| phone | string | O | E.164 |
| signature | string | O | ≤ 1,000, sanitized HTML/plain |
| avatar_url | string | O | |
| preferences | object | R | `{timezone:'Asia/Manila', date_format, week_start, theme, notifications:{in_app, digest_enabled, digest_time}}` |
| two_factor | object | O | `{enabled, secret_enc (encrypted), recovery_codes_hash[], confirmed_at}` |
| failed_logins | int | R | default 0 |
| locked_until | date | O | |
| last_login_at, last_login_ip_hash | date/string | O | |
| status | string | R | `active` / `disabled` |
| remember_token | string | O | |
**Idx:** `{email:1}` unique. **Rel:** `_id` = `advisor_id` in all other collections.

### 4.3.2 `clients`
| Field | Type | Req | Notes / validation |
|---|---|---|---|
| first_name, last_name | string | R | 1–60; letters, spaces, `-'.` |
| middle_name, suffix, nickname, preferred_name | string | O | ≤ 40 |
| sex | string | O | `male/female/other/not_stated` |
| civil_status | string | O | `single/married/widowed/separated/other` |
| birth_date | string | R for `client`; O for prospect | `YYYY-MM-DD`, past, age 0–110 |
| birth_md | string | derived | `MM-DD` (Feb 29 stored as `02-29`; observed 02-28 in non-leap years by logic) |
| phones | array<{value, label, primary}> | O* | E.164 `+639XXXXXXXXX`; ≤ 5; one primary |
| emails | array<{value, label, primary, status}> | O* | lowercase; status `valid/bounced/invalid`; ≤ 5; *at least one phone or email |
| phone_keys, email_keys | array<string> | derived | normalized values for indexed duplicate checks |
| address | object | O | `{line1, city, province, zip(4 digits)}` |
| occupation, employer | string | O | ≤ 80 |
| income_band | string | O | sensitive |
| status | string | R | `prospect/client/inactive` |
| source | object | O | `{type: referral/social/event/walk_in/other, detail}` |
| referred_by_client_id | ObjectId | O | → clients |
| tags | array<string> | O | ≤ 20, each ≤ 30 |
| relationships | array<{client_id, type}> | O | spouse/child/parent/sibling/other; no self |
| client_since | string | O | date; set at conversion |
| email_opt_out, do_not_contact | bool | R | default false |
| last_contacted_at | date | O | |
| last_reviewed_on, next_review_due | string | O | dates |
| stats | object | R | `{policy_count, annual_premium_cents, in_force_count}` (denormalized) |
| search | string | derived | lowercase name + phones + emails |
| source_import_job_id | ObjectId | O | → import_jobs |
**Idx:** `{status:1, archived_at:1}` · `{search:1}` · `{phone_keys:1}` · `{email_keys:1}` · `{birth_md:1}` · `{last_name:1, first_name:1}` · `{tags:1}` · `{next_review_due:1}` · `{source_import_job_id:1}` sparse.
**Validation:** JSON-schema requires `advisor_id, first_name, last_name, status`; service enforces contact rule and duplicate warning (BR-CLI-03).

### 4.3.3 `policies`
| Field | Type | Req | Notes |
|---|---|---|---|
| policy_number | string | R | 5–20 alphanumeric/hyphen; **unique per advisor** |
| owner_id | ObjectId | R | → clients (non-archived) |
| insured | object | R | `{client_id?, name}` (defaults to owner) |
| payor | object | O | `{client_id?, name}` |
| product | object | R | `{name, type: life/health/investment_linked/education/other, catalog_id?}` |
| status | string | R | `pending/in_force/lapsed/reinstated/surrendered/matured/cancelled/declined` |
| status_history | array<{from,to,reason,by,at}> | R | reason required for lapsed/surrendered/cancelled (BR-POL-03) |
| application_date, issue_date | string | issue R when in_force | `application_date ≤ issue_date ≤ today` for in_force |
| term_years, pay_term_years | int | O | 1–100 |
| sum_assured_cents | long | O | ≥ 0 |
| premium_cents | long | R | > 0 |
| mode | string | R | `monthly/quarterly/semi_annual/annual` |
| payment_method | string | O | `credit_card/auto_debit/bank/otc/other` |
| is_auto_pay | bool | R | derived from method; overridable |
| next_due_date | string | R if in_force | derived from schedule |
| anniversary_md | string | derived | from issue_date |
| riders | array<{name, premium_cents}> | O | ≤ 20 |
| beneficiaries | array<{name, relationship, class: primary/contingent, percent, client_id?}> | O | per class sum = 100 |
| links | array<{label, url}> | O | https only |
| is_historical | bool | R | issue > 90 days at registration (BR-DLV-01) |
| source_import_job_id | ObjectId | O | |
**Idx:** `{policy_number:1}` **unique** · `{owner_id:1}` · `{status:1, next_due_date:1}` · `{anniversary_md:1, status:1}` · `{issue_date:1}` · `{"product.type":1}`.

### 4.3.4 `premium_installments` *(supporting)*
| Field | Type | Req | Notes |
|---|---|---|---|
| policy_id, owner_id | ObjectId | R | |
| installment_no | int | R | ≥ 1 |
| due_date | string | R | ≥ policy issue_date |
| amount_cents | long | R | > 0 |
| status | string | R | `upcoming/paid/waived` (**overdue is derived**: `upcoming` and `due_date < today`) |
| paid_cents | long | R | ≥ 0 |
| payments | array<{date, amount_cents, method, reference, recorded_at}> | O | `date ≤ today` |
| lapse | object | O | `{level: watch/anticipated/critical, status: active/promised/contacted/dismissed/resolved/lapsed, flagged_at, promised_date, dismissed_reason, dismissed_at, resolved_at, last_evaluated_on}` |
**Idx:** `{policy_id:1, due_date:1}` **unique** · `{status:1, due_date:1}` · `{"lapse.status":1, "lapse.level":1}` · `{owner_id:1}`.

### 4.3.5 `prospects`
Prospect-specific data for a client whose `status = prospect`. 1:1 with its client (`client_id` unique).
| Field | Type | Req | Notes |
|---|---|---|---|
| client_id | ObjectId | R | → clients, **unique** |
| status | string | R | `new/contacted/qualified/not_interested/converted` |
| interests | array<string> | O | product types |
| estimated_ape_cents | long | O | ≥ 0 |
| next_followup_date | string | O | ≥ today when set |
| lost_reason | string | O | required for `not_interested` |
| converted_at | date | O | |
| notes_summary | string | O | |
**Idx:** `{client_id:1}` unique · `{status:1, next_followup_date:1}`.

### 4.3.6 `opportunities`
| Field | Type | Req | Notes |
|---|---|---|---|
| client_id | ObjectId | R | → clients |
| prospect_id | ObjectId | O | → prospects |
| title | string | R | 3–120 |
| product_interest | string | O* | *required from Proposal on |
| expected_ape_cents | long | O* | *> 0 from Proposal on |
| probability | int | R | 0–100 |
| stage | string | R | key from `settings.pipeline.stages` (default: lead, contacted, needs_analysis, proposal, application, issued) |
| position | double | R | ordering within column (fractional indexing) |
| status | string | R | `open/won/lost` |
| stage_history | array<{from,to,at,by,note}> | R | |
| lost_reason | string | O | required when `lost` |
| expected_close_date | string | O | ≥ creation date |
| next_action | object | O | `{date, note}` |
| application | object | O | `{product, premium_cents, mode, application_date, submission_date, status: draft/requirements_pending/submitted/under_review/additional_requirements/approved/issued/declined/withdrawn, requirements: [{name, status: missing/received/waived, due_date, received_at}], underwriting_notes}` |
| policy_id | ObjectId | O | required for `won` (BR-PIP-04) |
| last_activity_at | date | R | stale detection |
**Idx:** `{status:1, stage:1, position:1}` · `{client_id:1}` · `{last_activity_at:1}` · `{"application.status":1}`.

### 4.3.7 `tasks`
| Field | Type | Req | Notes |
|---|---|---|---|
| title | string | R | 3–120 |
| description | string | O | ≤ 1,000 |
| due_date | string | R | `YYYY-MM-DD` |
| due_time | string | O | `HH:mm` |
| priority | string | R | `high/medium/low` |
| category | string | R | `follow_up/policy_review/delivery/after_sales/lapse/greeting/meeting/admin` |
| status | string | R | `pending/in_progress/completed/cancelled` |
| completed_at | date | O | |
| completion_note | string | O | ≤ 500 |
| cancel_reason | string | O | e.g. `resolved`, `expired`, `dismissed` |
| links | object | O | `{client_id, policy_id, installment_id, opportunity_id, review_id, delivery_id, after_sales_id}` |
| source | object | R | `{type: manual/automation, rule_key?, subject_key?}` |
| remind_at | date | O | UTC instant (computed from Manila time) |
| reminded_at | date | O | prevents re-notify |
| recurrence | object | O | `{freq: daily/weekly/monthly/yearly, interval, until?}` |
| checklist | array<{text, done}> | O | ≤ 20 |
**Idx:** `{status:1, due_date:1}` · `{"links.client_id":1, status:1}` · `{remind_at:1, reminded_at:1}` sparse · `{"source.subject_key":1}` **unique, partial** (`source.type:'automation'`).
**Derived:** `is_overdue = status in (pending,in_progress) and due_date < today(Manila)`.

### 4.3.8 `greetings`  (birthday / anniversary events per year)
| Field | Type | Req | Notes |
|---|---|---|---|
| kind | string | R | `birthday/anniversary` |
| client_id | ObjectId | R | |
| policy_id | ObjectId | O | required for `anniversary` |
| year | int | R | |
| event_date | string | R | observed date (Feb 29 rule applied) |
| age_or_years | int | R | turning age / anniversary number |
| status | string | R | `upcoming/draft_prepared/scheduled/sent/greeted_manually/skipped/snoozed` |
| snoozed_until | string | O | |
| email_log_id | ObjectId | O | |
| task_id | ObjectId | O | |
| handled_at | date | O | |
**Idx:** `{kind:1, client_id:1, policy_id:1, year:1}` **unique** · `{event_date:1, status:1}`.

### 4.3.9 `policy_reviews`
| Field | Type | Req | Notes |
|---|---|---|---|
| client_id | ObjectId | R | |
| policy_ids | array<ObjectId> | O | scope |
| type | string | R | `annual/life_event/needs_based/ad_hoc` |
| status | string | R | `suggested/scheduled/completed/rescheduled/cancelled/missed` |
| scheduled_at | date | O | UTC instant; future when scheduling |
| scheduled_date | string | O | Manila date (for queries) |
| mode | string | O | `in_person/phone/video` |
| agenda | string | O | |
| checklist | array<{item, done}> | O | |
| notes, recommendations | string | O | |
| completed_at | date | O | |
| next_review_date | string | O | > review date |
| due_cycle | string | O | e.g. `2026` for suggestion idempotency |
| cancel_reason | string | O | |
**Idx:** `{client_id:1, status:1}` · `{scheduled_date:1, status:1}` · `{client_id:1, due_cycle:1}`.

### 4.3.10 `policy_deliveries`
| Field | Type | Req | Notes |
|---|---|---|---|
| policy_id | ObjectId | R | **unique** |
| client_id | ObjectId | R | |
| status | string | R | `awaiting_policy/ready/scheduled/delivered/failed/cancelled/delivered_historical` |
| received_on, scheduled_on, delivered_on | string | O | `delivered_on` between issue date and today |
| method | string | O | `in_person/courier/e_policy` |
| recipient | string | O | |
| checklist | array<{item, done}> | O | |
| free_look_end | string | O | computed |
| attempts | array<{at, outcome, note}> | O | |
**Idx:** `{policy_id:1}` unique · `{status:1, scheduled_on:1}`.

### 4.3.11 `after_sales_items` *(supporting)*
| Field | Type | Req | Notes |
|---|---|---|---|
| kind | string | R | `touchpoint/request` |
| client_id | ObjectId | R | |
| policy_id | ObjectId | O* | *required for policy-specific request types |
| type | string | R | touchpoint steps or request types (address_change, beneficiary_change, mode_change, reinstatement, fund_switch, withdrawal, claim, policy_copy, other) |
| description | string | O | ≤ 1,000 |
| priority | string | R | |
| status | string | R | `open/in_progress/waiting_client/submitted/waiting_company/completed/cancelled` |
| due_date | string | R | ≥ received_on |
| received_on | string | R | |
| reference_no | string | O | ≤ 40 |
| requirements | array<{name, done}> | O | |
| outcome | string | R on close | |
| sequence | object | O | `{policy_id, step_key}` for touchpoints (idempotency) |
**Idx:** `{status:1, due_date:1}` · `{client_id:1}` · `{"sequence.policy_id":1, "sequence.step_key":1}` unique partial.

### 4.3.12 `activities`  (timeline, notes, contact log, recent activity)
| Field | Type | Req | Notes |
|---|---|---|---|
| type | string | R | `note/contact/status_change/task/email/payment/pipeline/system/import` |
| client_id | ObjectId | O | |
| policy_id | ObjectId | O | |
| summary | string | R | ≤ 300 (shown in feeds) |
| payload | object | O | type-specific (`{channel, outcome, promised_date}` for contact; `{body}` for note ≤ 2,000) |
| actor_id | ObjectId | R | user or system id |
| actor_type | string | R | `user/system` |
| occurred_at | date | R | |
| pinned | bool | O | notes |
**Idx:** `{client_id:1, occurred_at:-1}` · `{policy_id:1, occurred_at:-1}` · `{occurred_at:-1}`.

### 4.3.13 `notifications`
| Field | Type | Req | Notes |
|---|---|---|---|
| kind | string | R | `lapse/birthday/anniversary/task/payment/approval/system/import` |
| title | string | R | ≤ 120 |
| body | string | O | ≤ 300 |
| link | string | O | in-app route |
| dedupe_key | string | O | unique with advisor_id when present |
| read_at | date | O | |
| expires_at | date | O | TTL candidate |
**Idx:** `{read_at:1, created_at:-1}` · `{dedupe_key:1}` unique partial · TTL on `expires_at` (90 days).

### 4.3.14 `email_templates`
| Field | Type | Req | Notes |
|---|---|---|---|
| name | string | R | unique per advisor |
| category | string | R | `birthday/anniversary/premium_reminder/lapse/delivery/review/after_sales/holiday/custom` |
| subject | string | R | ≤ 150 |
| body | string | R | ≤ 20,000; sanitized allowlist HTML |
| merge_fields | array<string> | derived | parsed from body/subject; must be in the allowed registry |
| is_system | bool | R | seeded defaults can be edited but not deleted |
| active | bool | R | |
**Idx:** `{name:1}` unique · `{category:1, active:1}`.

### 4.3.15 `email_logs`  (outbox + sent history)
| Field | Type | Req | Notes |
|---|---|---|---|
| client_id | ObjectId | R | |
| policy_id | ObjectId | O | |
| to | string | R | single recipient (individual messages) |
| subject, body | string | R | **rendered** content (immutable once sent) |
| template_id | ObjectId | O | |
| status | string | R | `draft/pending_approval/approved/scheduled/queued/sent/delivered/bounced/failed/cancelled/rejected` |
| status_reason | string | O | e.g. `expired`, `resolved`, `opt_out`, `invalid_email` |
| approval | object | O | `{by, at}` |
| scheduled_at | date | O | UTC |
| sent_at | date | O | |
| provider | object | O | `{name, message_id, response_code}` |
| attempts | int | R | ≤ 3 |
| error | string | O | sanitized |
| source | object | R | `{type: manual/automation/bulk, rule_key?, subject_key?}` |
| batch_id | string | O | bulk grouping |
| idempotency_key | string | R | **unique** — prevents double send |
| created_for | object | O | `{kind, year}` |
**Idx:** `{idempotency_key:1}` unique · `{status:1, scheduled_at:1}` · `{client_id:1, created_at:-1}` · `{batch_id:1}` · `{"source.subject_key":1}` unique partial.
**Guard:** model-level check — job refuses to send unless `status == approved|scheduled` **and** `approval.at` exists (BR-SAFE-02).

### 4.3.16 `automation_rules`
| Field | Type | Req | Notes |
|---|---|---|---|
| key | string | R | `birthday_prep, anniversary_prep, premium_due, auto_pay_verify, lapse_scan, review_suggest, delivery_sequence, task_reminders, digest, stale_flags, monthly_report` |
| enabled | bool | R | |
| params | object | R | rule-specific (`lead_days`, `template_id`, `time`, thresholds) |
| approval_mode | string | R | `manual` (default) / `auto` (blocked for lapse rules) |
| last_run_at, last_status | date/string | O | |
**Idx:** `{key:1}` unique.

### 4.3.17 `automation_logs`
| Field | Type | Req | Notes |
|---|---|---|---|
| rule_key | string | R | |
| run_id | string | R | groups one execution |
| run_date | string | R | Manila date |
| subject_key | string | R | e.g. `bday:<clientId>:2026` |
| outcome | string | R | `created/skipped_duplicate/skipped_opt_out/skipped_invalid/error/dry_run` |
| reason | string | O | |
| output | object | O | `{task_id?, email_log_id?, flag_installment_id?, greeting_id?}` |
| dry_run | bool | R | |
**Idx:** `{rule_key:1, subject_key:1}` **unique, partial** (`outcome:'created'`) — the idempotency lock · `{run_id:1}` · `{run_date:-1}` · TTL 365 days on `created_at`.

### 4.3.18 `import_jobs`
| Field | Type | Req | Notes |
|---|---|---|---|
| entity | string | R | `clients/policies` |
| filename, size_bytes, sha256 | string/int | R | file not retained after 24 h |
| status | string | R | `uploaded/analyzed/previewed/committing/committed/failed/rolled_back` |
| mapping | object | O | `{<target>: <source column>}` |
| options | object | R | `{duplicate_action: skip/update_empty/overwrite/create, silent: true}` |
| counts | object | R | `{read, valid, created, updated, skipped, rejected}` |
| template_name | string | O | saved mapping |
| committed_at, rollback_deadline, rolled_back_at | date | O | deadline = +14 days |
| error | string | O | |
**Idx:** `{status:1, created_at:-1}`.

### 4.3.19 `import_rows` *(supporting)*
| Field | Type | Notes |
|---|---|---|
| import_job_id | ObjectId | R, → import_jobs |
| row_number | int | R |
| raw | object | R, original cells |
| normalized | object | O |
| status | string | R, `valid/duplicate/rejected/created/updated/skipped` |
| errors | array<{field, message}> | O |
| duplicate_of | ObjectId | O |
| target_id | ObjectId | O (created/updated record) |
**Idx:** `{import_job_id:1, row_number:1}` unique · `{import_job_id:1, status:1}` · TTL 30 days after job commit/failure.

### 4.3.20 `settings` (one document per advisor)
| Section | Content |
|---|---|
| `thresholds` | `lapse_days_after_due: 5`, `grace_days: 31`, `lapse_watch_days_before: 3`, `critical_days_before_grace_end: 7`, `premium_reminder_days: 5`, `autopay_verify_days: 2`, `birthday_lead_days: 3`, `delivery_overdue_days: 7`, `review_interval_months: 12`, `review_suggest_days_before: 30`, `free_look_days`, `stale_opportunity_days: 30`, `stale_request_days: 14`, `draft_expiry_days: 14`, `historical_policy_days: 90` |
| `pipeline` | `stages: [{key, label, probability, color, order}]`, `lost_reasons[]` |
| `catalogs` | `products[]`, `tags[]`, `sources[]`, `task_categories[]`, `request_types[]`, `review_checklist[]`, `delivery_checklist[]`, `requirement_items[]` |
| `after_sales_sequence` | `[{step_key, day_offset, title, with_draft}]` |
| `email` | `sender_name`, `reply_to`, `daily_limit: 100`, `unsubscribe_footer`, `provider_status` |
| `automation` | `paused: false`, `run_time: "06:00"`, `digest_time: "07:00"` |
| `targets` | `[{period: "2026-11", ape_target_cents, policy_target}]` |
| `report_presets` | `[{name, type, params}]` |
| `retention` | `archive_purge_days: 30` |
**Idx:** `{advisor_id:1}` unique. **Validation:** numeric ranges enforced in `SettingsService` (e.g. `lapse_days_after_due` 1–60).

### 4.3.21 `audit_logs` *(supporting; append-only)*
| Field | Type | Notes |
|---|---|---|
| actor_id, actor_type | ObjectId/string | user/system |
| action | string | `create/update/delete/restore/status_change/approve/send/login/login_failed/export/import/rollback/settings` |
| entity, entity_id | string/ObjectId | |
| before, after | object | changed fields only; sensitive values masked |
| ip_hash, user_agent | string | |
| at | date | |
**Idx:** `{entity:1, entity_id:1, at:-1}` · `{at:-1}` · `{action:1, at:-1}`. The application DB user has **insert/find only** on this collection (custom Atlas role).

## 4.4 Validation strategy (three layers)
1. **Frontend (Zod):** immediate feedback; not trusted.
2. **Laravel FormRequest + Services:** authoritative; business rules (BR-*).
3. **MongoDB `$jsonSchema`:** guardrail for required fields, types, and enums (`validationLevel: moderate`, `validationAction: error`). Index and validator definitions are managed by an idempotent artisan command (`php artisan db:sync-schema`) because Mongo has no relational migrations.

## 4.5 Transactions and consistency
Use multi-document transactions (Atlas replica set) for: record payment (installment + lapse flag + tasks + drafts + activity), policy registration (policy + installments + delivery + stats), prospect conversion, opportunity won, client merge, import commit/rollback. Denormalized `clients.stats` are updated inside the same transaction and rebuilt nightly as a safety net.

## 4.6 Data lifecycle
| Data | Retention |
|---|---|
| Soft-deleted records | purge after 30 days (configurable) via scheduled job; explicit hard-delete available |
| `automation_logs` | 365 days |
| `import_rows` | 30 days |
| `notifications` | 90 days (TTL) |
| `audit_logs` | ≥ 2 years |
| `email_logs` | retained; body redacted after 24 months (setting) |

## 4.7 Initial seed data (Phase 4)
Default settings document, default email templates, default pipeline stages, default after-sales sequence, default automation rules (all `manual` approval). Synthetic demo data only for dev environments.
