# 5. REST API Specification (v1)

Base URL: `https://app.<domain>/api/v1` · Format: JSON (UTF-8) · Auth: Sanctum session cookie + CSRF header · Timezone for business dates: Asia/Manila.

## 5.1 Conventions

### Authentication and headers
| Header | Use |
|---|---|
| `Cookie: laravel_session, XSRF-TOKEN` | Set by login; sent automatically (`credentials: 'include'`) |
| `X-XSRF-TOKEN` | Required on POST/PUT/PATCH/DELETE (value of the XSRF cookie) |
| `Accept: application/json` | Required |
| `Idempotency-Key` | Required on `POST /email/*/approve*` and `POST /imports/{id}/commit`; repeated key returns the original result |
| `If-Match: <version>` | Optional on PATCH; mismatch → `409` |

**Every endpoint except** `GET /sanctum/csrf-cookie`, `POST /auth/login`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `GET /health` **requires an authenticated session** (`auth:sanctum`). All data is scoped to the signed-in advisor; another advisor's IDs return `404`.

### Response shapes
```json
// Single
{ "data": { "id": "665f…", "…": "…" } }
// List
{ "data": [ … ], "meta": { "page": 1, "per_page": 25, "total": 132, "last_page": 6 } }
// Error (all non-2xx)
{ "message": "The given data was invalid.", "code": "validation_failed",
  "errors": { "email": ["Enter a valid email address."], "phones.0.value": ["Use a PH mobile number."] } }
```
| HTTP | `code` | Meaning |
|---|---|---|
| 200/201/204 | — | OK / created / no content |
| 401 | `unauthenticated` | No/expired session |
| 403 | `forbidden` | Authenticated but not allowed (policy) |
| 404 | `not_found` | Missing or not owned |
| 409 | `version_conflict` / `duplicate` / `invalid_transition` | Concurrency, unique violation, rule violation |
| 419 | `csrf_mismatch` | Missing/invalid CSRF token |
| 422 | `validation_failed` / `rule_violation` | Field errors or business rule (`errors` or `rule: "BR-LAP-06"`) |
| 423 | `account_locked` | Too many failed logins |
| 429 | `too_many_requests` | Throttled (`Retry-After` header) |
| 500 | `server_error` | Unexpected (no internals leaked; `request_id` returned) |

### Lists
Query params: `page`, `per_page` (≤ 100), `sort` (`-created_at`, `name`), `q` (search), module filters (listed per endpoint), `include` (e.g. `include=owner,installments`), `fields` (sparse), `archived=true|only`. Dates `YYYY-MM-DD`; money in **centavos** (`premium_cents`); IDs 24-hex strings. Rate limits: auth routes 5/min/IP+email; API 120/min/user; email approve/send 30/min; imports 5/hour.

### Resource ID field
All resources return `id`, `created_at`, `updated_at`, `version`. Only module-specific fields are listed below.

---
## 5.2 Authentication
| Method | Path | Purpose | Request | Response | Errors |
|---|---|---|---|---|---|
| GET | `/sanctum/csrf-cookie` | Initialize CSRF cookie | — | 204 | — |
| POST | `/auth/login` | Sign in | `{email, password, remember?, two_factor_code?}` | `{data:{user}}` or `{requires_two_factor:true}` | 422 invalid; 401 generic "These credentials do not match"; 423 locked; 429 |
| POST | `/auth/logout` | Sign out | — | 204 | |
| GET | `/auth/me` | Current user + preferences | — | `{data:{id,name,email,role,agent_code,preferences,two_factor_enabled}}` | 401 |
| PATCH | `/auth/me` | Update profile/preferences | `{name?, phone?, agent_code?, signature?, preferences?}` | user | 422 |
| POST | `/auth/change-password` | Change password | `{current_password, password, password_confirmation}` | 204 (other sessions revoked) | 422 (policy: ≥ 12 chars, not common) |
| POST | `/auth/forgot-password` | Request reset link | `{email}` | 202 always (no account enumeration) | 429 |
| POST | `/auth/reset-password` | Complete reset | `{token, email, password, password_confirmation}` | 204 | 422 |
| POST | `/auth/2fa/setup` | Begin TOTP | — | `{secret, qr_svg, recovery_codes}` (shown once) | |
| POST | `/auth/2fa/confirm` | Activate | `{code}` | 204 | 422 |
| DELETE | `/auth/2fa` | Disable | `{password}` | 204 | |
| GET | `/auth/sessions` | List sessions | — | `[{id,ip_masked,agent,last_active,current}]` | |
| DELETE | `/auth/sessions/{id}` · `/auth/sessions` | Revoke one / all others | — | 204 | |

## 5.3 Dashboard
| Method | Path | Purpose | Query | Response |
|---|---|---|---|---|
| GET | `/dashboard/summary` | KPI cards | `period=this_month\|30d\|ytd` | `{data:{kpis:[{key,value,previous,href}], generated_at}}` — keys: `clients, policies, birthdays, anniversaries, lapses, after_sales, prospects, opportunities` |
| GET | `/dashboard/panels` | Tasks today/overdue, events (14 d), premiums (14 d), activities (20), pending approvals | — | `{data:{tasks_today:[], tasks_overdue:[], events:[], premiums:[], activities:[], pending_approvals:int}}` |
| GET | `/dashboard/charts` | Chart datasets | `period` | `{data:{client_growth:[{month,new,total}], policy_distribution:[{type,count}], monthly_sales:[{month,ape_cents,target_cents}], task_completion:[{week,completed,pending}], pipeline:[{stage,count,value_cents}]}}` |

Cached 5 minutes; invalidated on related writes.

## 5.4 Clients
| Method | Path | Purpose | Request / Query | Response | Errors |
|---|---|---|---|---|---|
| GET | `/clients` | List/search | `q, status, tag, birth_month, has_policy, last_contacted_before, source, city, sort` | list of client summaries (`id, full_name, status, primary_phone, primary_email, next_birthday, policy_count, annual_premium_cents, last_contacted_at, tags`) | |
| POST | `/clients` | Create | body below | `201 {data:client, duplicates:[…]}` | 422; 409 `duplicate` unless `allow_duplicate:true` |
| GET | `/clients/{id}` | Detail | `include=policies,prospect,opportunities,relationships` | client | 404 |
| PATCH | `/clients/{id}` | Update | partial; `version` | client | 422, 409 |
| DELETE | `/clients/{id}` | Archive | — | 204 | 409 `rule_violation` BR-POL-05 unless `force_policies:true` |
| POST | `/clients/{id}/restore` | Restore | — | client | |
| DELETE | `/clients/{id}/permanent` | Hard delete (privacy request) | `{confirm: "<full name>"}` | 204 | 422 |
| POST | `/clients/check-duplicates` | Pre-check | `{first_name,last_name,birth_date,phone,email}` | `{data:[{id,full_name,match:"exact\|probable",reason}]}` | |
| POST | `/clients/{id}/merge` | Merge duplicate into this | `{source_id}` | client | 422 |
| POST | `/clients/bulk` | Bulk tag/export/task | `{ids[], action:"add_tag\|create_task\|prepare_email", params}` | `{data:{processed,failed:[{id,reason}]}}` | |
| GET | `/clients/{id}/timeline` | Combined timeline | `type, cursor` | cursor-paginated activities | |
| POST | `/clients/{id}/notes` | Add note | `{body ≤2000, pinned?}` | activity | |
| POST | `/clients/{id}/contacts` | Log contact | `{channel, outcome, note?, promised_date?, occurred_at}` | activity | |
| GET | `/clients/export` | Export filtered | same filters + `format=xlsx\|csv` | file (or 202 with job) | |

**Create request**
```json
{
  "first_name": "Maria", "last_name": "Santos", "birth_date": "1988-03-14",
  "phones": [{"value": "0917 123 4567", "primary": true}],
  "emails": [{"value": "maria@example.com", "primary": true}],
  "status": "prospect", "source": {"type": "referral", "detail": "Jose Reyes"},
  "tags": ["VIP"], "allow_duplicate": false
}
```
**Validation errors (422):** `first_name.required`, `birth_date` must be a past date, `phones.0.value` invalid PH number, `contact` ("Provide a mobile number or an email"), `emails.0.value` format.

## 5.5 Policies and premiums
| Method | Path | Purpose | Request / Query | Response | Errors |
|---|---|---|---|---|---|
| GET | `/policies` | List | `q, status, type, mode, client_id, due_from, due_to, issue_year, anniversary_month` | policy summaries (`policy_number, owner{id,name}, product, status, premium_cents, mode, next_due_date`) | |
| POST | `/policies` | Register | `{policy_number, owner_id, insured?, product{name,type}, status, application_date?, issue_date?, premium_cents, mode, payment_method?, term_years?, sum_assured_cents?, riders[], beneficiaries[]}` | `201 policy` + generated installments count | 422 (BR-POL-02/07, dates); 409 `duplicate` with `existing_id` |
| GET | `/policies/{id}` | Detail | `include=installments,delivery,reviews` | policy | |
| PATCH | `/policies/{id}` | Update details | partial + `version` | policy | 422/409 |
| POST | `/policies/{id}/status` | Change status | `{to, reason?, confirm_text?}` — `lapsed` requires `reason ≥5` and `confirm_text:"LAPSED"` | policy | 409 `invalid_transition` (BR-POL-03); 422 |
| DELETE | `/policies/{id}` · POST `/{id}/restore` | Archive / restore | | | |
| GET | `/policies/{id}/installments` | Premium schedule | `status` | installments (`derived_status: upcoming\|due\|overdue\|paid\|partial\|waived`) | |
| POST | `/installments/{id}/payments` | Record payment | `{date, amount_cents, method?, reference?}` | installment + `effects:{flag_cleared, tasks_cancelled, drafts_cancelled}` | 422 (future date, amount ≤ 0); `overpayment` handled via `apply_excess:true` |
| POST | `/installments/{id}/waive` | Waive | `{reason}` | installment | |
| GET | `/policies/export` | Export | filters | file | |

## 5.6 Prospects, opportunities, applications
| Method | Path | Purpose | Request | Response | Errors |
|---|---|---|---|---|---|
| GET | `/prospects` | List | `q, status, followup_due, source` | prospects with client summary | |
| POST | `/prospects` | Create prospect (creates client + prospect + Lead opportunity) | client fields + `{interests[], estimated_ape_cents?, next_followup_date?}` | `{data:{client, prospect, opportunity}}` | 422/409 duplicate |
| GET/PATCH | `/prospects/{id}` | Detail / update | | | |
| POST | `/prospects/{id}/convert` | Convert to client | `{confirm:true}` | client | 422 if no birth date |
| POST | `/prospects/{id}/lost` · `/reopen` | Not interested / reopen | `{reason}` | prospect | 422 reason |
| GET | `/opportunities` | List | `stage, status, client_id, stale, min_ape, max_ape` | opportunities | |
| GET | `/opportunities/board` | Kanban data | `q, product` | `{data:{stages:[{key,label,count,value_cents,weighted_cents,items:[…]}]}}` | |
| POST | `/opportunities` | Create | `{client_id, title, product_interest?, expected_ape_cents?, expected_close_date?, probability?}` | opportunity | 422 |
| GET/PATCH/DELETE | `/opportunities/{id}` | CRUD | | | |
| POST | `/opportunities/{id}/move` | Change stage / position | `{stage, position?, note?}` | opportunity | 422 `rule_violation` BR-PIP-02 `{missing:["expected_ape_cents"]}`; 409 version |
| POST | `/opportunities/{id}/won` | Mark won | `{policy_id}` | opportunity | 422 BR-PIP-04 |
| POST | `/opportunities/{id}/lost` · `/reopen` | | `{reason}` | | |
| PUT | `/opportunities/{id}/application` | Create/update application | `{product, premium_cents, mode, application_date?, submission_date?, status, underwriting_notes?}` | application | 422 date order |
| PATCH | `/opportunities/{id}/application/requirements/{index}` | Update requirement | `{status, received_at?, due_date?}` | application | |
| GET | `/pipeline/summary` | Counts/values/conversion | — | stage metrics | |

## 5.7 Tasks
| Method | Path | Purpose | Request / Query | Response |
|---|---|---|---|---|
| GET | `/tasks` | List | `view=today\|overdue\|upcoming\|all, status, priority, category, source, client_id, due_from, due_to, q` | tasks (`is_overdue` derived) |
| GET | `/tasks/calendar` | Month grid | `month=YYYY-MM` | `[{date,count,items}]` |
| POST | `/tasks` | Create | `{title, due_date, due_time?, priority, category, links?, remind_offset_minutes?, recurrence?, description?}` → 201 |
| GET/PATCH/DELETE | `/tasks/{id}` | CRUD | | |
| POST | `/tasks/{id}/complete` | Complete | `{note?}` | task (+ `next_occurrence`) |
| POST | `/tasks/{id}/reopen` | Reopen | | task |
| POST | `/tasks/bulk` | Bulk | `{ids[], action:"complete\|reschedule\|priority\|delete", params}` | `{processed, failed}` |
Errors: 422 (`title` 3–120, `due_date` required, recurrence invalid).

## 5.8 Greetings (birthdays & anniversaries)
| Method | Path | Purpose | Request / Query | Response |
|---|---|---|---|---|
| GET | `/greetings` | Events in range | `from, to, kind, status, tag` (default next 30 days) | greetings with client summary, policy summary, `has_valid_email` |
| GET | `/greetings/calendar` | Month dots | `month` | |
| POST | `/greetings/{id}/prepare` | Create draft | `{template_id?}` | `{data:{greeting, email_log}}` — 422 `no_valid_email` (offers call task) |
| POST | `/greetings/bulk-prepare` | Many | `{ids[], template_id}` | `{prepared, excluded:[{id,reason}]}` |
| POST | `/greetings/{id}/mark-greeted` | Manual | `{channel?, note?}` | |
| POST | `/greetings/{id}/skip` · `/snooze` | | `{until?}` | |

## 5.9 Anticipated lapses
| Method | Path | Purpose | Request | Response / Errors |
|---|---|---|---|---|
| GET | `/lapses` | Flagged installments | `level, status, product_type, min_days, max_days, contacted` | rows `{installment_id, policy, client, due_date, amount_cents, days_overdue, grace_days_remaining, level, status, last_contact}` |
| GET | `/lapses/summary` | Counts and ₱ by level | — | `{watch:{count,cents}, anticipated:{…}, critical:{…}}` |
| POST | `/lapses/{installmentId}/contact` | Log attempt | `{channel, outcome, note?, promised_date?}` | flag status → contacted/promised; 422 promised date must be ≥ today |
| POST | `/lapses/{installmentId}/dismiss` | Dismiss | `{reason ≥5}` | |
| POST | `/lapses/{installmentId}/reminder` | Prepare reminder draft | `{template_id?}` | email_log (draft only) |
| — | Mark lapsed | via `POST /policies/{id}/status` `{to:"lapsed", reason, confirm_text:"LAPSED"}` | **only path to Lapsed** (BR-SAFE-01) |

## 5.10 Policy reviews, deliveries, after sales
| Method | Path | Purpose | Request |
|---|---|---|---|
| GET | `/reviews` | List | `status, from, to, client_id` |
| GET | `/reviews/suggestions` | Clients due | — |
| POST | `/reviews` | Schedule | `{client_id, policy_ids?, type, scheduled_at (future), mode?, agenda?}` |
| GET/PATCH | `/reviews/{id}` | | |
| POST | `/reviews/{id}/complete` | Complete | `{checklist, notes, recommendations, next_review_date?, create_opportunity?}` |
| POST | `/reviews/{id}/reschedule` · `/cancel` | | `{scheduled_at}` / `{reason}` |
| GET | `/deliveries` | List | `status, overdue, from, to` |
| GET/PATCH | `/deliveries/{id}` | Update schedule/method/checklist | |
| POST | `/deliveries/{id}/attempt` | Log failed attempt | `{outcome, note, reschedule_to?}` |
| POST | `/deliveries/{id}/deliver` | Mark delivered | `{delivered_on, recipient, method, checklist?}` → 422 if date before issue/future; response `effects:{after_sales_created:n}` |
| GET | `/after-sales` | List | `kind, status, type, overdue, client_id` |
| POST | `/after-sales` | New request | `{client_id, policy_id?, type, description?, priority, due_date, requirements?}` |
| GET/PATCH | `/after-sales/{id}` | | |
| POST | `/after-sales/{id}/status` | Progress | `{status, note?, reference_no?}` |
| POST | `/after-sales/{id}/complete` | Close | `{outcome (required)}` |

## 5.11 Activities and notifications
| Method | Path | Purpose |
|---|---|---|
| GET | `/activities` | Recent activity feed (`limit`, `type`, `client_id`, `cursor`) |
| GET | `/notifications` | List (`unread=true`) with `meta.unread_count` |
| POST | `/notifications/{id}/read` · `/notifications/read-all` | Mark read |
| DELETE | `/notifications/{id}` | Dismiss |
| GET | `/search` | Global search `?q=` → grouped `{clients[], policies[], tasks[]}` (max 5 each) |

## 5.12 Email
| Method | Path | Purpose | Request | Response / Errors |
|---|---|---|---|---|
| GET/POST | `/email/templates` | List/create | `{name, category, subject, body}` | 422 unknown merge field |
| GET/PATCH/DELETE | `/email/templates/{id}` | | | system templates not deletable (409) |
| POST | `/email/templates/{id}/preview` | Render | `{client_id, policy_id?}` | `{subject, body, missing_fields:[]}` |
| GET | `/email/messages` | Outbox/history | `status, source, client_id, from, to, batch_id` | |
| POST | `/email/drafts` | Create draft | `{client_id, template_id?, subject?, body?, policy_id?}` | `201` status `pending_approval`; 422 opt-out / invalid email |
| POST | `/email/drafts/bulk` | Prepare many | `{client_ids[], template_id, filters?}` | `{batch_id, prepared:n, excluded:[{client_id,reason}]}` |
| PATCH | `/email/messages/{id}` | Edit draft | `{subject, body}` → status returns to `pending_approval` |
| POST | `/email/messages/{id}/approve` | Approve (+ optional schedule) | `{scheduled_at?}` + `Idempotency-Key` | 200 → queued/scheduled; 422 `unresolved_merge_fields`; 409 if not pending |
| POST | `/email/messages/approve-bulk` | Approve batch | `{batch_id, exclude_ids[], confirm_count}` + `Idempotency-Key` | `{approved, skipped}`; 422 if `confirm_count` ≠ pending count |
| POST | `/email/messages/{id}/reject` · `/cancel` | | `{reason?}` | |
| POST | `/email/messages/{id}/retry` | Retry failed | | |
| POST | `/email/test` | Send test to advisor's own address | `{template_id\|subject+body}` | 202 |
| GET | `/email/limits` | Today's sent / limit / queued | | |
There is **no endpoint that sends an unapproved email**; approval endpoints are the only path to `queued`.

## 5.13 Automation
| Method | Path | Purpose | Request | Response |
|---|---|---|---|---|
| GET | `/automation/rules` | All rules with state | — | rules + last run |
| PATCH | `/automation/rules/{key}` | Enable/params | `{enabled?, params?, approval_mode?}` | 422 if `approval_mode:"auto"` on lapse rule; `auto` requires `confirm:"ENABLE AUTO SEND"` |
| POST | `/automation/rules/{key}/dry-run` | Preview outputs | — | `{would_create:[{subject_key, kind, summary}]}` (writes nothing except a `dry_run` log) |
| POST | `/automation/rules/{key}/run` | Run now | — | 202 `{run_id}` |
| GET | `/automation/logs` | Run log | `rule_key, outcome, from, to, run_id` | |
| POST | `/automation/pause` · `/resume` | Global switch | | |
| GET | `/automation/failed-jobs` · POST `/{id}/retry` | Failed jobs | | |

## 5.14 Reports
| Method | Path | Query | Response |
|---|---|---|---|
| GET | `/reports/production` | `from,to,group=month\|quarter\|year,compare=previous` | series + totals + `definitions[]` |
| GET | `/reports/pipeline` | `from,to` | stage counts, conversion, avg days, win/loss reasons |
| GET | `/reports/persistency` | `cohort_from,cohort_to` | cohorts with in-force % |
| GET | `/reports/client-base` | `from,to` | growth, age bands, by product/source, top clients |
| GET | `/reports/activity` | `from,to` | counts |
| GET | `/reports/lapse` | `from,to` | flagged, recovered, lapsed, ₱ recovered |
| GET | `/reports/{type}/export` | same + `format=xlsx\|csv\|pdf` | file or `202 {job_id}`; includes disclaimer |
| GET/POST/DELETE | `/reports/presets` | `{name, type, params}` | |
Errors: 422 (`from > to`, range > 5 years).

## 5.15 Imports
| Method | Path | Purpose | Request | Response |
|---|---|---|---|---|
| POST | `/imports` | Upload | multipart `file` (.xlsx/.csv ≤ 10 MB), `entity` | `201 {id, headers[], sample_rows[], suggested_mapping, row_count}`; 422 type/size; 413 |
| POST | `/imports/{id}/preview` | Validate with mapping | `{mapping, options:{duplicate_action}, template_name?}` | 202 → job; `GET /imports/{id}` returns `counts, status:"previewed", sample_errors[], duplicates[]` |
| GET | `/imports/{id}` | Status/progress | | |
| GET | `/imports/{id}/rows` | Rows | `status, page` | |
| GET | `/imports/{id}/errors.csv` | Error report | | CSV |
| POST | `/imports/{id}/commit` | Commit | `{confirm:true}` + `Idempotency-Key` | 202; 409 if not previewed |
| POST | `/imports/{id}/rollback` | Roll back | `{confirm:true}` | 202; 409 after deadline or dependents → `{blocked:[…]}` |
| GET/POST/DELETE | `/imports/templates` | Mapping templates | | |
| GET | `/imports` | History | | |

## 5.16 Settings and system
| Method | Path | Purpose |
|---|---|---|
| GET / PATCH | `/settings` | Whole document; PATCH by section `{thresholds:{lapse_days_after_due:7}}` (range-validated; audited) |
| GET/PUT | `/settings/pipeline` | Stages, probabilities (≥ 3 stages; keys immutable once used) |
| GET/PUT | `/settings/catalogs/{name}` | products, tags, sources, categories, checklists |
| GET/PUT | `/settings/targets` | Production targets |
| GET | `/audit-logs` | Read-only (`entity, action, from, to`) |
| POST | `/data/export` | Full export (async) → notification with download link (24 h) |
| GET | `/health` | `{status:"ok", db:"ok", queue:"ok", version}` (unauthenticated, no sensitive detail) |

## 5.17 Contract management
OpenAPI 3.1 file is the source of truth; frontend TypeScript types and Zod schemas are generated from it; contract tests run in CI against the Laravel app. Breaking changes require `/api/v2`.
