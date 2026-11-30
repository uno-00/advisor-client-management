# Phase 3: System Design, Technical Design Document (TDD)
**Project:** Personal Financial Advisor CRM & Automation System ("AdvisorDesk")
**Status:** DRAFT for review. **Phase 4 (Development) will not start until explicitly approved.**
**Inputs:** Phase 1 (approved), Phase 2 SRS (approved) in `docs/phase2/`.

## 1. Deliverables index

| # | Required deliverable | Document |
|---|---|---|
| 1 | System Architecture Document | [01-System-Architecture.md](01-System-Architecture.md) |
| 2 | UI/UX Design Specifications | [02-UIUX-Design-and-Wireframes.md](02-UIUX-Design-and-Wireframes.md) §2.1–2.4 |
| 3 | Wireframes (all 14 modules + login, profile, modals, import) | [02-UIUX-Design-and-Wireframes.md](02-UIUX-Design-and-Wireframes.md) §2.5 |
| 4 | React Folder Structure (layouts, pages, components, hooks, state, types, validation, mock data, API layer, routing) | [03-Frontend-Architecture.md](03-Frontend-Architecture.md) |
| 5 | Database Schema (17 required collections + 4 supporting) | [04-Database-Schema.md](04-Database-Schema.md) §4.3 |
| 6 | Entity / Document Relationship Diagram | [04-Database-Schema.md](04-Database-Schema.md) §4.2 |
| 7 | API Specification (18 groups) | [05-API-Specification.md](05-API-Specification.md) |
| 8 | Automation Workflow Diagrams (7 workflows) | [06-Automation-Design.md](06-Automation-Design.md) §6.4 |
| 9 | Security Design | [07-Security-Design.md](07-Security-Design.md) |
| 10 | Technical Design Document | this file |

Diagrams use Mermaid and ASCII; open in VS Code with a Markdown preview that supports Mermaid (or paste into any Mermaid viewer).

## 2. Design summary

**Architecture:** React SPA → Laravel REST API (`/api/v1`, Sanctum cookie auth) → MongoDB Atlas; Redis for queue/cache/sessions; Laravel Scheduler + queue workers for automation; email provider for approved messages only. One Linux VPS, same-site deployment. Modular monolith with thin controllers and rule-owning services.

**Safety guarantees designed into the structure (not just policy):**
| Guarantee | Mechanism |
|---|---|
| A policy is never lapsed automatically | No scheduler code path writes `status = lapsed`; the only endpoint is `POST /policies/{id}/status` with reason + typed confirmation; automation writes only `installments.lapse` flags (BR-SAFE-01) |
| No email goes out unapproved | `email_logs` send job re-verifies `approval.at` and status; no endpoint sends directly; auto-send is per-rule, opt-in, typed-confirmed, blocked for lapse rules; non-prod uses a sink (BR-SAFE-02/03) |
| No duplicate automation | Unique partial index on `automation_logs(rule_key, subject_key)` plus unique keys on tasks and emails (BR-DUP) |
| Tenant isolation ready | `advisor_id` on every document, leading every index; global scope; policies; 404 on foreign IDs |
| No money/date drift | Integer centavos; date-only strings for business dates; Manila conversion only at scheduling |

**Frontend:** the existing prototype remains the visual baseline; the API client has a `mock`/`live` switch so modules go live one at a time.

## 3. Traceability: Phase 2 → Phase 3

| Phase 2 area | Design location |
|---|---|
| 14 modules (FR-*) | Wireframes §2.5; routes §2.6; API groups §5.3–5.16; collections §4.3 |
| BR-* business rules | Service catalog (Arch §1.4); transitions and validation (API §5.5–5.12); collection validations |
| AUT-01..12 | Automation §6.1–6.4; `automation_rules`, `automation_logs` |
| Workflows A–N | Wireframes + API call sequences (e.g. C → §5.15; M → §5.12 bulk) |
| NFR-SEC/PRV | Security Design §7.1–7.9 |
| NFR-PERF/SCL/INT | Indexes, caching, queues, transactions, centavos/dates (Arch §1.3, Schema §4.1/4.5) |
| NFR-BCK | Security §7.8 |
| NFR-ACC/RSP/USE | UI §2.3–2.4 |
| Data requirements §2 | Collections §4.3 (mapping noted in §4.3 intro) |
| Acceptance criteria | Testing approach: Arch §1.6, Frontend §4.9, Automation §6.5, Security §7.9 |

## 4. Design decisions that adjust or clarify Phase 2 (need your confirmation)

| # | Item | Decision | Why |
|---|---|---|---|
| C1 | **`prospects` collection** (you listed it) vs. Phase 2 "prospect uses the Client record" (FR-NBU-002) | Both kept: `prospects` is a **1:1 profile** on a client whose `status = prospect` (interests, estimated APE, follow-up, lost reason). Conversion sets `clients.status = client` and `prospects.status = converted`. | No duplicate person records and no re-entry on conversion |
| C2 | Four collections beyond your list: `premium_installments`, `after_sales_items`, `import_rows`, `audit_logs` | Added | Needed by the approved SRS (premium monitoring, After Sales, import preview/rollback, append-only audit); embedding them would create unbounded documents |
| C3 | `greetings` = per-year birthday/anniversary event state; `activities` = timeline, notes, contact log; applications embedded in `opportunities`; lapse flag embedded in installments | As defined | Matches your list while keeping every Phase 2 entity |
| C4 | **TanStack Query** added to the frontend stack | Proposed (not yet installed) | Caching, invalidation, optimistic updates; replaces the prototype's hand-rolled context store |
| C5 | **Cookie-based Sanctum** instead of bearer tokens | Chosen | Safer for a first-party SPA; avoids Mongo token-model customization |
| C6 | Business dates stored as `YYYY-MM-DD` strings | Chosen | Eliminates timezone drift for birthdays/due dates |
| C7 | Overdue states are derived, not stored | Chosen | No stale statuses; supports BR-PRM-06 |

## 5. Still-open items

| # | Item | Blocks |
|---|---|---|
| O1 | **Excel sample** not provided: import mapping is generic with a mapping UI; sample needed to tune parsing, defaults and the saved mapping template | Quality of import in Phase 4 (not the design) |
| O2 | Grace period (31 days assumed) and the lapse levels' exact thresholds | `settings.thresholds` defaults only (configurable) |
| O3 | Premium modes, product catalog vs free text (Q4/Q5) | Defaults in `settings.catalogs`; changeable later |
| O4 | Family links (Q8) | Designed as optional `clients.relationships`; UI can be deferred |
| O5 | Email provider and sending domain (Q6) | Needed before real sending; sink works without it |
| O6 | Compliance clearance (Q3) | Required before real client data is loaded |
| O7 | Confirm D2 vertical slices, D3 DB queue in dev, D5 VPS | Roadmap |

## 6. Technical risks surfaced by the design

| # | Risk | Mitigation |
|---|---|---|
| T1 | PHP `mongodb` extension blocked on the dev PC by Windows Application Control (seen with `gd`/`pdo_mysql`) | **Spike 1 before Phase 4 API work**; fallback WSL2/Docker or another dev host |
| T2 | `mongodb/laravel-mongodb` feature gaps (transactions need replica set; some Eloquent relations differ) | Services use explicit queries/transactions; test on Atlas dev cluster; spike |
| T3 | Reports via aggregation pipelines can be slow without indexes | Index list in §4.3; cache dashboard; measure at 1,000 clients / 3,000 policies |
| T4 | Manila vs UTC bugs in scheduling | Single `Manila` helper; frozen-time tests incl. Feb 29 and midnight boundaries |
| T5 | Large or malformed Excel files | Streaming reader, limits, preview-before-commit, rollback |
| T6 | Scope: 14 modules + automation | Vertical slices in priority order (P0 → P2) with a feature freeze after approval |

## 7. Proposed Phase 4 plan (for approval)

| Step | Work | Output |
|---|---|---|
| 4.0 | **Spikes:** (1) PHP mongodb extension + Atlas connection from Laravel; (2) Sanctum cookie auth with a Mongo `users` collection; (3) DB queue + scheduler locally | Go/no-go note |
| 4.1 | Project scaffold: Laravel API, CI, schema sync command, seed settings/templates/rules; frontend `api` seam + TanStack Query + mock/live adapters | Running skeleton |
| 4.2 | **Slice 1:** Auth + Settings + Clients | Live login, client CRUD, duplicates |
| 4.3 | **Slice 2:** Policies + premiums + Tasks + Activities/Notifications | Registration, payments, tasks |
| 4.4 | **Slice 3:** Greetings + Lapses + Email Center + Automation engine | Safe automation end-to-end (sink email) |
| 4.5 | **Slice 4:** Prospects/New Business + Opportunities/Pipeline | Kanban live |
| 4.6 | **Slice 5:** Reviews + Deliveries + After Sales | Servicing modules |
| 4.7 | **Slice 6:** Import/Export + Reports + Dashboard on live data | Excel migration ready |
| 4.8 | Hardening: security review, performance, accessibility, backups, UAT | Release candidate |

Each slice ends with: tests for its BR-*/AC-* items, a demo, and your sign-off before the next slice.

## 8. Approval checklist

Please confirm or amend:
- [ ] C1–C7 above
- [ ] Architecture (cookie Sanctum, Redis, single VPS, same-site domain)
- [ ] Collection list and schema (including the 4 supporting collections)
- [ ] API surface and conventions
- [ ] Wireframes and visual system
- [ ] Phase 4 plan and slice order (and adding TanStack Query)
- [ ] Open items O1–O7 (especially the Excel sample and compliance clearance)

Waiting for your explicit approval before Phase 4: Development.
