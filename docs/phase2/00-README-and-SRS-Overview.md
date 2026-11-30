# Phase 2: Requirements Analysis, Software Requirements Specification (SRS)
**Project:** Personal Financial Advisor CRM & Automation System ("AdvisorDesk")
**Status:** DRAFT for review. Phase 3 (System Design) will not start until explicitly approved.
**Timezone / currency:** Asia/Manila, PHP (₱)

## Document set

| File | Contents |
|---|---|
| `00-README-and-SRS-Overview.md` | This file: introduction, assumptions, glossary, actors, open questions, traceability |
| `01-Functional-Requirements-A.md` | Modules 1–6 (Dashboard → Policy Review) |
| `02-Functional-Requirements-B.md` | Modules 7–14 (Policy Delivery → Settings) |
| `03-Business-Rules-and-Automation.md` | Business rules (BR-*) and automation requirements (AUT-*) |
| `04-Workflows-and-Use-Cases.md` | Workflows A–N and use-case descriptions (UC-*) |
| `05-NFR-Data-and-Acceptance.md` | Nonfunctional requirements, data requirements, acceptance criteria |

## 1. Introduction

### 1.1 Purpose
Specify what the system must do, in testable terms, so Phase 3 (design) can proceed without ambiguity.

### 1.2 Product scope
A private, single-advisor CRM that centralizes clients, policies, key dates, lapses, servicing, new business, pipeline, tasks, email, reports and settings. Automation prepares work (tasks, drafts, flags) for the advisor; it never acts irreversibly on its own.

### 1.3 Independent-tool statement
This is an independent productivity application. It is **not** an official Pru Life UK system, does not connect to company systems, and does not determine official policy status. Every policy status shown is the advisor's own record. This statement appears on the login page, in Settings → About, and in the footer of generated reports. Outgoing emails carry the advisor's own identity, never company branding unless the advisor adds it.

### 1.4 Decisions received and assumptions

| # | Phase 1 question | Answer / assumption | Status |
|---|---|---|---|
| D1 | Dashboard sequencing | **Prototype.** The existing build is a UI reference only; it will be rebuilt against real requirements. | Confirmed |
| D2 | Frontend-first vs. vertical slices | Assumed **vertical slices per module** (UI + API + DB together). | Assumption, please confirm |
| D3 | Redis in dev | Assumed **database queue locally**, Redis in production; revisit at Spike 2. | Assumption |
| D4 | Excel sample | **Not provided.** Import requirements are written generically (column mapping UI). A sample is needed before Phase 3 to fix the mapping templates. | Open |
| D5 | Hosting | Assumed **single small VPS** (Linux). | Assumption |
| D6 | Anticipated-lapse threshold | **5 days past due date** flags a policy as an anticipated lapse. Configurable in Settings. | Confirmed (interpretation below) |
| D7 | Compliance clearance | **Not answered.** Treated as an open risk; privacy controls in NFR-PRV are mandatory regardless. | Open |
| D8 | Grace period | Not specified. Assumed **configurable, default 31 days** from due date, used only to show remaining days. To be verified against the advisor's actual product terms. | Open |

**Interpretation of D6:** A policy enters the "Anticipated Lapse" list when its premium remains unpaid **5 or more calendar days after the due date**. Additional early-warning levels are defined in BR-LAP-02. The system never declares a policy lapsed (BR-LAP-06).

### 1.5 Glossary

| Term | Meaning |
|---|---|
| Advisor | The system user (a financial advisor). Future: multiple advisors, each seeing only their own data. |
| Client | A person with at least one policy, or a converted prospect. |
| Prospect | A person not yet a policy owner. |
| Opportunity | A potential sale tied to a client or prospect, tracked in the pipeline. |
| APE | Annualized premium equivalent, the sales-production measure in ₱. |
| Policy status (advisor-recorded) | In Force, Pending, etc. See BR-POL-03. |
| Draft | An email prepared by the system or advisor, not yet approved. |
| Approval | Explicit advisor action authorizing a draft to be sent. |
| Automation run | One execution of an automation rule for one subject on one date. |
| Subject key | Unique identifier for a run (e.g. `birthday:client123:2026`), used to prevent duplicates. |

### 1.6 Actors

| Actor | Description |
|---|---|
| Advisor | Primary user. Full access to own data. |
| System Scheduler | Time-triggered process that scans data, creates tasks, drafts and notifications. |
| Email Provider | External service that delivers approved emails. |
| (Future) Admin / Assistant | Out of v1. Data model carries `advisor_id` on every record to enable it. |

### 1.7 Requirement conventions
- IDs: `FR-<MODULE>-nnn`, `BR-<AREA>-nn`, `AUT-nn`, `NFR-<AREA>-nn`, `UC-nn`, `AC-<MODULE>-nn`.
- Priority (MoSCoW): **M**ust, **S**hould, **C**ould, **W**on't (v1).
- "System shall" is mandatory language. Dates are `Asia/Manila` calendar dates unless stated.

### 1.8 Module priority tiers (from Phase 1)

| Tier | Modules |
|---|---|
| P0 | Client Management, Policy Management, Task Management, Settings |
| P1 | Birthdays & Anniversaries, Anticipated Lapses, New Business, Sales Pipeline, Email Center, Dashboard (live data) |
| P2 | Policy Review, Policy Delivery, After Sales, Reports & Analytics |

## 2. Cross-cutting requirements (apply to every module)

| ID | Requirement | Pri |
|---|---|---|
| FR-X-001 | Every record carries `advisor_id`, `created_at`, `updated_at`, `created_by`. | M |
| FR-X-002 | Deleting a client, policy or opportunity is a **soft delete** (archive) recoverable for 30 days; permanent delete requires typed confirmation. | M |
| FR-X-003 | Every list supports search, filters, sorting, pagination (default 25) and shows an empty state and loading state. | M |
| FR-X-004 | Every form validates on the client and again on the server, shows field-level errors, and preserves input on failure. | M |
| FR-X-005 | Create / update / delete / status-change / send / import actions write an audit entry (who, when, what, before/after). | M |
| FR-X-006 | Each client and policy detail view shows a combined activity timeline (notes, tasks, emails, status changes). | S |
| FR-X-007 | Destructive or outward-facing actions (delete, send email, mark lapsed, bulk update) require a confirmation dialog. | M |
| FR-X-008 | Global search covers client name, phone, email, policy number, task title. | M |
| FR-X-009 | Monetary values display as `₱1,234.00`; stored as integer centavos. | M |
| FR-X-010 | Lists with ≥1 row support CSV/Excel export of the current filtered view. | S |
| FR-X-011 | A "Last updated" and "Data as of" indicator is shown on derived/aggregated views. | S |

## 3. Open questions for the advisor (blocking Phase 3 where marked)

| # | Question | Blocks |
|---|---|---|
| Q1 | Provide an Excel sample (names removed): sheet names, columns, row counts. | Phase 3 import design (blocking) |
| Q2 | Confirm the grace period and which policy types it applies to (D8). | BR-LAP |
| Q3 | Have you cleared storing client data here with your agency/compliance? (D7) | Go-live, not design |
| Q4 | Which premium modes do you handle (monthly, quarterly, semi-annual, annual)? Any others? | Policy data model |
| Q5 | Do you want a product catalog (pre-defined product names) or free-text product names? | Policy form |
| Q6 | Which email address/domain will emails send from? | Email design |
| Q7 | Preferred time for the daily scan and morning digest (default 6:00 AM)? | AUT schedule |
| Q8 | Should the system track a client's **household/family** relationships (spouse, children, beneficiaries as linked clients) in v1? | Client data model |
| Q9 | Confirm D2 (vertical slices), D3 (DB queue in dev) and D5 (VPS). | Roadmap |

## 4. Traceability summary

| Phase 1 objective | Covered by |
|---|---|
| Single source of truth, Excel replacement | Client, Policy, Import (BR-IMP, Workflow C) |
| Never miss key moments | Birthdays & Anniversaries, Anticipated Lapses, AUT-01..AUT-06 |
| Reduce manual follow-up | Task Management, Email Center, AUT-* |
| Pipeline and production visibility | Sales Pipeline, Reports, Dashboard |
| Privacy and security | NFR-SEC, NFR-PRV |
| Multi-advisor readiness | FR-X-001, NFR-SCL |
