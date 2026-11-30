# AdvisorDesk — Database Architecture (MySQL)

Database: `financial_advisor_crm` · Engine: InnoDB · Charset: `utf8mb4` / `utf8mb4_unicode_ci` · Server: MySQL 8 or XAMPP's MariaDB 10.4+.

Derived from the React frontend's actual types (`src/types/*.ts`) and module screens. Conventions:

- **Money** is whole centavos in `BIGINT UNSIGNED` columns named `*_cents` (no floating point, same as the frontend).
- **Business dates** (birth date, due date, issue date…) are `DATE` in Asia/Manila; event times are `TIMESTAMP` in UTC.
- **Enums** are stored as `VARCHAR` and validated in PHP (enum classes) so values can be added without an `ALTER TABLE`.
- **Ownership:** every top-level record has `user_id → users.id`. A user can only read or change their own records (`OwnedModelPolicy`). Child rows (dependents, installments, …) are reached through their parent.
- **Derived values are not stored:** "overdue", "partial", "anticipated lapse", ages, next birthdays, KPIs are computed from the rows (as the mock API does today).
- **Soft archive:** clients use `archived_at` (restorable), not hard deletes. Policies are never deleted; they are cancelled.
- **Sensitive data:** `clients.income_band` and `client_notes.body` use Laravel's `encrypted` cast (AES-256, key = `APP_KEY`). Passwords use bcrypt via the `hashed` cast.

## Entity overview

```
users ─┬─< clients ─┬─< client_tags
       │            ├─< dependents
       │            ├─< client_notes
       │            ├─< policies ─┬─< policy_beneficiaries
       │            │             ├─< policy_events            (history)
       │            │             ├─< installments ──< payments
       │            │             │               └──< lapse_follow_ups
       │            │             ├─< policy_reviews
       │            │             └── policy_deliveries (1:1)
       │            ├─< after_sales
       │            ├─< new_business_cases ──< new_business_requirements
       │            ├─< opportunities
       │            └─< email_messages
       ├─< tasks, appointments, email_templates, client_updates ──< client_update_recipients
       ├── advisor_settings (1:1)
       ├─< import_jobs, backups, audit_logs, activities
       └─< documents (polymorphic: client, policy, payment receipt, delivery signature)
```

## Tables

| Table | Key columns | Relationships / constraints | Indexes |
|---|---|---|---|
| `users` | name, email (unique), password (bcrypt), role, agent_code, phone, agency, license_no, is_active | — | email unique |
| `advisor_settings` | user_id (unique), monthly_ape_target_cents, lapse_threshold_days (default 5), reminder_rules (JSON) | user_id → users cascade | user_id unique |
| `clients` | first/middle/last name, suffix, sex, civil_status, birth_date, email, phone, address_line1, city, province, zip, occupation, employer, income_band (encrypted), status, source, client_since, last_contacted_at, archived_at | user_id → users cascade | (user_id, status), (user_id, last_name, first_name), (user_id, client_since), email, phone |
| `client_tags` | client_id, tag | client_id → clients cascade | unique (client_id, tag), tag |
| `dependents` | client_id, name, relationship, birth_date, is_beneficiary, percent (0–100) | client_id → clients cascade | client_id |
| `client_notes` | client_id, body (encrypted) | client_id → clients cascade | client_id |
| `policies` | user_id, client_id (owner), policy_number, product_name, product_type, status, issue_date, premium_cents, mode, payment_method, sum_assured_cents, insured_name, insured_relationship, insured_birth_date | user_id → users cascade; client_id → clients restrict | unique (user_id, policy_number); (user_id, status); client_id; issue_date |
| `policy_beneficiaries` | policy_id, name, relationship, percent | policy_id → policies cascade | policy_id |
| `policy_events` | policy_id, kind, message, from_status, to_status, reason, user_id | policy_id → policies cascade; user_id → users set null | (policy_id, created_at) |
| `installments` | policy_id, installment_no, due_date, amount_cents, waived | policy_id → policies cascade | unique (policy_id, installment_no); due_date |
| `payments` | installment_id, paid_on, amount_cents, method, reference, verified_at, verified_by | installment_id → installments cascade; verified_by → users set null | installment_id; paid_on |
| `lapse_follow_ups` | installment_id, channel, note, promised_date, user_id | installment_id → installments cascade | (installment_id, created_at) |
| `policy_reviews` | policy_id, due_date, status, scheduled_date, completed_date, outcome, notes | policy_id → policies cascade | (status, due_date) |
| `policy_deliveries` | policy_id (unique), status, method, scheduled_date, delivered_date, notes | policy_id → policies cascade | policy_id unique; status |
| `after_sales` | user_id, client_id, policy_id, type, status, due_date, completed_date, notes | client_id → clients cascade; policy_id → policies set null | (user_id, status, due_date) |
| `new_business_cases` | user_id, client_id, product_name, product_type, ape_cents, stage, submitted_date, notes | client_id → clients restrict | (user_id, stage) |
| `new_business_requirements` | case_id, key, label, required, received, received_at | case_id → new_business_cases cascade | unique (case_id, key) |
| `opportunities` | user_id, client_id, title, stage, expected_premium_cents, probability, lost_reason | client_id → clients cascade | (user_id, stage) |
| `tasks` | user_id, client_id, contact_name (free text when not linked to a client), title, due_date, due_time, priority, status, category, completed_at | client_id → clients set null | (user_id, status, due_date) |
| `appointments` | user_id, client_id, contact_name (free text when not linked), type, title, date, time, detail | client_id → clients set null | (user_id, date) |
| `email_templates` | user_id, name, category, subject, body | user_id → users cascade | unique (user_id, name) |
| `email_messages` | user_id, client_id, to_email, subject, body, kind, source, status, template_id, related_installment_id, related_key, scheduled_for, approved_at, approved_by, sent_at, rejected_reason | client_id → clients cascade; template_id → email_templates set null; related_installment_id → installments set null | (user_id, status); related_key |
| `client_updates` | user_id, subject, body, image_path, image_name, image_mime, image_size, status, sent_at | user_id → users cascade | (user_id, status) |
| `client_update_recipients` | client_update_id, client_id, sent_at | both cascade | primary (client_update_id, client_id) |
| `documents` | user_id, documentable (morph), category, original_name, stored_path, mime_type, size_bytes | user_id → users cascade | documentable morph index |
| `import_jobs` | user_id, file_name, kind, status, total, created_count, updated_count, skipped_count, error_count | user_id → users cascade | (user_id, created_at) |
| `backups` | user_id, kind, size_bytes, stored_path | user_id → users cascade | (user_id, created_at) |
| `activities` | user_id, client_id, type, message | client_id → clients set null | (user_id, created_at) |
| `audit_logs` | user_id, action, target, ip_address, user_agent | user_id → users set null | (user_id, created_at) |

Framework tables (Laravel defaults): `password_reset_tokens`, `sessions`, `cache`, `cache_locks`, `jobs`, `job_batches`, `failed_jobs`, `notifications`, `personal_access_tokens` (Sanctum).

## Business rules kept in the application layer
Policy status transitions (BR-POL-03), beneficiary shares = 100% (BR-POL-07), no automatic lapse (BR-SAFE-01), no email without approval (BR-SAFE-02), duplicate client detection (BR-CLI-03), New Business requirements (BR-NB-0x). The frontend's mock API (`src/services/adapters/mock/*`) is the executable reference for these rules; Phase 2 ports them into Laravel services.

## Field-by-field check against the frontend (done 2026-11-28)
Every field in `src/types/domain.ts`, `modules.ts`, `clients.ts`, `policies.ts` and `index.ts` maps to a column above, or is derived:
- Stored: all client profile fields incl. address parts, tags, dependents (beneficiary share), notes, documents; policy insured / sum assured / beneficiaries / history (with reason); installments (waived), payments (verified, reference, receipt via `documents`); opportunities (lost reason); reviews, deliveries (signed document via `documents`), after-sales, new-business cases with conditional requirements (`required`), lapse follow-ups (promised date), email drafts (kind, template, schedule, related key, rejection reason), client updates (+ picture + recipients), templates, settings (target, lapse threshold, reminder rules), imports, backups, activity feed, audit log, notifications.
- Derived (not stored): premium status (paid / pending verification / partial / overdue / not yet due), days overdue, lapse risk, next birthday / anniversary, age, KPIs and reports, "client since" = earliest policy issue date when policies exist.
- Gap found and fixed in this design: tasks and appointments can name a person who isn't a saved client (Quick Add), so both have a free-text `contact_name`.
