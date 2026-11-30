# 1. System Architecture Document

## 1.1 Context and goals
A private, single-advisor CRM, designed so multiple advisors can be added without redesign. Architecture goals: **simple to operate** (one VPS), **safe by default** (no unapproved email, no auto-lapse), **idempotent automation**, **clean seam** between frontend and API, **tenant-ready** data model.

## 1.2 High-level architecture

```
                        ┌──────────────────────────────────────────┐
   Advisor browser      │               VPS (Linux)                 │
 ┌────────────────┐     │  ┌────────┐    ┌───────────────────────┐ │
 │ React SPA      │HTTPS│  │ Nginx  │───▶│ PHP-FPM · Laravel API │ │       ┌───────────────┐
 │ (Vite build,   │────▶│  │ TLS,   │    │  /api/v1  (Sanctum)   │─┼──────▶│ MongoDB Atlas │
 │  static files) │◀────│  │ static │    └───────┬───────────────┘ │ TLS   │ (replica set, │
 └────────────────┘     │  └────────┘            │ dispatch        │       │  backups)     │
                        │                  ┌─────▼──────┐          │       └───────────────┘
                        │  cron (1 min) ─▶ │ Scheduler  │          │
                        │                  └─────┬──────┘          │       ┌───────────────┐
                        │                  ┌─────▼──────┐  ┌─────┐│  API  │ Email provider│
                        │                  │ Queue      │◀▶│Redis││──────▶│ (Brevo/Resend/│
                        │                  │ workers    │  └─────┘│       │  SES)         │
                        │                  └────────────┘         │       └───────────────┘
                        └──────────────────────────────────────────┘
```

| Component | Technology | Responsibility |
|---|---|---|
| SPA | React 19, Vite, TypeScript, Tailwind, React Router, React Hook Form + Zod, Recharts, dnd-kit, Lucide | UI, client-side validation (convenience), optimistic UI |
| Web server | Nginx | TLS, static SPA, reverse proxy `/api` to PHP-FPM, security headers, gzip |
| API | Laravel (current LTS-supported release), PHP 8.4, `mongodb/laravel-mongodb` | Auth, business rules, validation, persistence, reporting, email, orchestration |
| Auth | Laravel Sanctum, **SPA cookie mode** | Session + CSRF; same-site deployment |
| Database | MongoDB Atlas (replica set) | Documents, indexes, transactions, backups |
| Queue / cache / sessions | Redis | Jobs, throttling, locks, cache, sessions (prod) |
| Scheduler | Laravel Scheduler (system cron every minute) | Time-based automation |
| Email | Laravel Mail via provider API/SMTP | Delivery of **approved** messages only |
| Observability | Laravel logs, Sentry (optional), health endpoint | Errors and uptime |

**Same-site deployment:** SPA at `https://app.<domain>` and API at `https://app.<domain>/api` (or `api.<domain>` on the same registrable domain) so cookie auth works with `SameSite=Lax`.

## 1.3 Architectural decisions (ADRs)

| ID | Decision | Rationale | Alternatives rejected |
|---|---|---|---|
| ADR-01 | Sanctum **cookie/session** auth, not bearer tokens | HttpOnly cookie is not readable by JS (XSS resilience); built-in CSRF; fits a first-party SPA | Bearer tokens in localStorage (XSS exposure); Sanctum token model needs a Mongo override |
| ADR-02 | Modular monolith (single Laravel app), not microservices | One developer, one VPS, simple ops | Microservices (needless complexity) |
| ADR-03 | Business rules live in **Service classes**; controllers are thin | Testable rules (BR-*), reuse between API, jobs and commands | Fat controllers / model observers |
| ADR-04 | Automation idempotency via **unique index** on `automation_logs(advisor_id, rule_key, subject_key)` | Atomic, race-free duplicate prevention (BR-DUP-01) | In-code "exists?" checks (race conditions) |
| ADR-05 | Money as **integer centavos**; dates as **date-only strings `YYYY-MM-DD`** for business dates, UTC `Date` for timestamps | No float errors; no timezone drift (NFR-INT-05) | Floats; Date objects for birthdays |
| ADR-06 | Derived states (Overdue task, overdue installment, risk level) are **computed at query time**, not stored, except lapse-flag workflow state | Avoids stale data; one source of truth | Nightly status rewrites |
| ADR-07 | Denormalized counters on `clients.stats` updated by services (and rebuilt nightly) | Fast client lists and dashboard | Aggregation on every request |
| ADR-08 | **Soft delete** via `archived_at` + 30-day purge job | Recoverability (FR-X-002) | Hard delete |
| ADR-09 | Optimistic concurrency with `version` field; `If-Match`/`version` in PATCH | Prevents silent overwrite (NFR-INT-06) | Last-write-wins |
| ADR-10 | Server state in frontend via **TanStack Query** (proposed new dependency); Context only for auth/UI | Caching, invalidation, optimistic updates, loading states | Hand-rolled fetch in contexts (what the prototype does) |
| ADR-11 | `VITE_API_MODE=mock|live` switch in the frontend API client | Lets frontend work continue before the API exists and keeps the prototype useful | Rewrite per integration |
| ADR-12 | Dev queue = `database`/`sync`; prod queue = Redis | Windows dev has no native Redis | Requires WSL/Memurai in dev |
| ADR-13 | Email **sink** driver (log/Mailpit) for non-production | BR-SAFE-03 | Real provider in dev |

> ADR-10 adds a dependency (`@tanstack/react-query`). It needs your approval in Phase 4.

## 1.4 Backend layered design

```
HTTP request
  → Middleware (throttle, auth:sanctum, EnsureAdvisorScope, SetTimezone)
  → FormRequest (validation + authorize)           app/Http/Requests
  → Controller (thin: call service, return Resource)  app/Http/Controllers/Api/V1
  → Service (business rules BR-*, transactions)     app/Services/<Module>
  → Repository/Query (complex queries, aggregations)  app/Repositories (only where needed)
  → Eloquent-Mongo Model (+ BelongsToAdvisor trait / global scope)  app/Models
  → API Resource (shape output)                     app/Http/Resources
Side effects: Events → Listeners → Jobs (queue)    app/Events, Listeners, Jobs
Time-based: Console Commands + Scheduler           app/Console
```

| Concern | Design |
|---|---|
| Multi-tenancy | `BelongsToAdvisor` trait adds a global scope `where advisor_id = auth()->id()` and sets it on create; jobs set the advisor explicitly. Cross-tenant ID access returns 404. |
| Authorization | One Laravel **Policy** per model (`view`, `update`, `delete`, specific abilities such as `markLapsed`, `approveEmail`). |
| Validation | `FormRequest` classes per endpoint; shared rule objects (`PhMobile`, `MoneyCents`, `DateNotFuture`, `PolicyNumberUnique`). |
| Transactions | Services wrap multi-document writes in `DB::transaction()` (payment + flag clear + task cancel; import commit; client merge; opportunity won). |
| Errors | Central exception handler maps to the JSON error envelope (see API spec). |
| Config | Business thresholds in `settings` (per advisor), cached 5 min; infrastructure config in `.env`. |
| Time | App timezone `UTC` internally; `Asia/Manila` helper (`Manila::today()`, `Manila::at()`) used for all business-date logic. |
| Audit | `Auditable` trait writes to `audit_logs` on create/update/delete/status change with before/after (sensitive values masked). |

### Service catalog
`AuthService`, `ClientService` (dup check, merge, conversion), `PolicyService` (register, status transitions, schedule generation), `PremiumService` (record payment, installment states), `LapseService` (risk evaluation, flag lifecycle), `GreetingService`, `TaskService` (create, complete, recurrence, cancel-resolved), `ReviewService`, `DeliveryService`, `AfterSalesService`, `ProspectService`, `OpportunityService` (stage rules), `EmailService` (render, approve, schedule, send guard), `AutomationService` (rule runner, idempotency), `ReportService`, `ImportService`, `SettingsService`, `NotificationService`, `ActivityService`, `DashboardService`, `SearchService`.

## 1.5 Background processing

| Queue | Jobs | Notes |
|---|---|---|
| `default` | Notifications, activity writes, stat recalculation | Fast |
| `emails` | `SendApprovedEmail` | Rate-limited via Redis (daily and per-minute); 3 retries with backoff (1m, 5m, 15m) |
| `automation` | `RunAutomationRule` (one per rule per advisor) | `WithoutOverlapping` lock per advisor+rule |
| `imports` | `ParseImportFile`, `CommitImport`, `RollbackImport` | Chunked (500 rows), progress updates |
| `reports` | `GenerateReportExport` | Large exports only |

Failed jobs go to `failed_jobs` (stored in Mongo or file) and surface in Settings → Automation → Failed jobs.

## 1.6 Environments

| Env | Frontend | API | DB | Queue | Email |
|---|---|---|---|---|---|
| Local dev | Vite dev server (proxy `/api`) | `php artisan serve` | Atlas **dev** cluster / M0 (synthetic data only) | database/sync | Log/Mailpit sink |
| Staging (optional) | Static build | VPS | Atlas staging | Redis | Sink + advisor-only allowlist |
| Production | Nginx static | PHP-FPM | Atlas prod | Redis + Supervisor | Real provider |

CI (GitHub Actions): lint, type-check, unit/feature tests, build, dependency audit. Deploy: pull, `composer install --no-dev`, `php artisan migrate` (index sync command), cache config/routes, restart queue workers, build and publish SPA.

## 1.7 Cross-cutting design patterns
- **Resource envelope & typed contract:** OpenAPI file in `/docs/api/openapi.yaml`, generated TypeScript types for the frontend.
- **Stateless API** apart from the session store (Redis).
- **Locks:** scheduler runs `onOneServer()`; automation per advisor uses a Redis lock.
- **Feature flags:** `settings.automation.paused` global pause (AUT-R5).
- **Soft-fail email:** provider outage never blocks the app; messages remain `queued`.

## 1.8 Deployment topology and sizing
Single VPS: 2 vCPU / 4 GB RAM, Ubuntu LTS, Nginx, PHP-FPM, Redis, Supervisor (queue workers), cron. Atlas shared/M10 tier. Estimated load: < 5 requests/second peak; the design carries ×10 headroom (NFR-SCL-02).

## 1.9 Traceability to Phase 2
Auth/security → NFR-SEC; idempotency → BR-DUP; centavos/date rules → NFR-INT-05; queue-based long work → NFR-SCL-03; sink email → BR-SAFE-03; multi-tenancy → NFR-SCL-01.
