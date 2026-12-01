# Phase 4 change log: spec updates and decisions

Records every place the frontend build departs from, or extends, the approved Phase 2/3 documents.
**Status:** for advisor review. Items marked ❓ need your confirmation.

## Spec update received (15-module feature list)
The advisor supplied a revised list of modules and features. It supersedes the earlier 14-module outline where they differ.

| # | Change | Effect | Status |
|---|---|---|---|
| CR-1 | **New module: Premium Payment Tracking** (module 4 of 15) | New sidebar item "Premium Payments" (`/payments`, placeholder until built). Premium statuses are now Paid / Pending Verification / Partial / Overdue / Not Yet Due. Overdue is *derived*, never stored, and never changes a policy's status (BR-PRM-06, BR-SAFE-01). | Applied |
| CR-2 | **File uploads in v1** (client documents, payment receipts, signed delivery documents). Phase 2/3 said links only. | Stage A mocks the UI (type/size validation, file name stored). **Stage B needs a storage decision**: non-public disk on the VPS vs. Atlas GridFS, plus the upload rules from Security Design §7.5 (type + magic-byte check, size cap, random names, optional antivirus). | ❓ decide before Stage B |
| CR-3 | **Pipeline stages** replaced: Lead → Initial Contact → Needs Analysis → Presentation → Follow-up → Application → Closed Won / Closed Lost. "Prospects" and "Leads" are list views, not extra stages. | Dashboard pipeline overview and seed data use these stages. Stages stay configurable in Settings (Phase 3 §4.3.20). | Applied (confirm reading of "Prospects/Leads") ❓ |
| CR-4 | **Dashboard KPIs** changed to: Total Clients, Active Policies, Total Premiums, Pending Payments, Overdue Payments, Upcoming Renewals, Upcoming Birthdays, Tasks & Follow-ups, Sales Performance (+ Recent Activities panel). | Previous cards (Anticipated Lapses, Pending After Sales, Active Prospects, Open Opportunities, Upcoming Anniversaries) removed from the dashboard; they remain in their own modules. Definitions are documented in `src/types/dashboard.ts`. | Applied |
| CR-5 | New client features: dependents/beneficiaries, client documents, client notes, activity history, occupation & income | Part of the Clients module (next step). | Pending |
| CR-6 | Email Center: select multiple clients, bulk sending, scheduling, sent history | Same approval rule as Phase 2: **no email is sent without advisor approval** (BR-SAFE-02). | Pending |
| CR-7 | Settings: Backup & Restore, Import/Export, Activity Logs, Email Configuration | Backup/restore is a Stage B/Phase 6 concern; Stage A provides the screens only. | Pending |

## Decisions made while building the Dashboard (Stage A, step 3)
| Item | Decision |
|---|---|
| Source of dashboard numbers | Every figure is derived from one mock database (`src/data/mock/seed.ts`) by pure functions (`services/adapters/mock/selectors.ts`). Nothing is hardcoded. Tests recompute each KPI independently. |
| "Total Premiums" | Annualized premium (APE) of active policies; the card also shows what was collected this month. |
| "Pending Payments" | Unpaid/partial installments due in the next 30 days **plus** payments received but not yet verified. Overdue items are counted separately, never twice. |
| "Upcoming Renewals" | Policy anniversaries (renewal dates) in the next 30 days, excluding the issue year. ❓ Say if "renewal" should mean something else (e.g. an annual-premium due date). |
| Monthly sales target | Placeholder ₱1,200,000 APE per month until the Settings module owns targets. ❓ Please give your real target. |
| Reminder button | "Prepare reminder" creates a draft **awaiting approval**; it cannot send. One pending draft per installment (BR-DUP-01). |
| Anticipated lapse | Policy counts when an installment is unpaid ≥ **5 days** past due (your confirmed threshold). Flag only. |
| Notifications | Derived from the same data (worst overdue premium, next birthday, overdue tasks, payments awaiting verification). |
| Architecture | `CrmStore` (prototype local state) removed. Pages read through TanStack Query hooks → `api` seam → mock adapters. Moving to Laravel means writing live adapters; the UI does not change. |
| Automation timings (Stage B) | Phase 4 prompt schedule applies: birthdays 7/3/0 days; anniversaries 7/0; premium reminders 30/15/7/0 days before and after due while unconfirmed; reviews 7/1/0. Supersedes the Phase 3 defaults. |

## Known gaps (not hidden)
- Only the Dashboard is built. The other 14 modules are placeholders.
- Date inputs use the browser's date picker; Philippine-format display is not yet applied everywhere.
- Charts render at zero size in the test environment, so chart *drawing* is verified only by running the app, not by tests.
- No visual (screenshot) verification has been done. Please review in a browser.

## Stage A, step 4: Client Management (all mock)
Advisor direction: **"all mock na muna"**: everything stays on mock data until the frontend is approved.

| Item | Decision |
|---|---|
| File storage question (CR-2) | Deferred to Stage B. In Stage A, documents record **metadata only** (name, category, size, type). The UI says so; no bytes are stored. |
| Upload rules | PDF/JPG/PNG/DOCX, ≤ 5 MB, double-extension and dangerous-extension names rejected, declared type must match the extension. Enforced in the browser **and** again in the mock API (the real server will add magic-byte checks). |
| Duplicates (BR-CLI-03) | Matches on mobile, email, or name + birth date. Creation is **blocked with a warning** and only proceeds when the advisor chooses "Create anyway". Editing never lets a client take another client's mobile number. |
| Archive (BR-POL-05) | Archiving a client with active policies needs a second, explicit "Archive anyway" confirmation. Archived clients leave lists, dashboard KPIs, birthdays and notifications; restore is one click. |
| Prospect → client (BR-CLI-02) | One-click convert; needs a birth date; sets "client since" and updates the Total Clients KPI. |
| Beneficiaries | Shares per client can't exceed 100%; non-beneficiary dependents never carry a share. (Per-policy beneficiary rules arrive with Policies.) |
| Bulk actions | Add tag, export selected. "Create task for selected" and "Prepare email" arrive with Tasks/Email Center. |
| CSV export | Cells starting with `= + - @` are neutralized (formula-injection protection); UTF-8 BOM so Excel shows ₱ and accents correctly. |
| Income | Stored as an optional band, not an exact figure (privacy: NFR-PRV-01). |
| Deferred | Client-linked "household" relationships (Q8) and client merge (FR-CLI-011) are not built. |

Tests: 198 passing (up from 123). New coverage: phone/upload/CSV helpers, client form rules, the mock Clients API rules, and UI flows (pagination, search, filters, selection, duplicate warning, notes, dependents, archive confirmation, conversion).

## Stage A, step 5: Policies (all mock)
| Item | Decision |
|---|---|
| Data model | `Policy` now carries `insured` (self or another person), optional `sumAssuredCents`, `beneficiaries[]` (per policy), `documents[]` (metadata only) and `history[]` (newest first). The seed fills these for all existing policies. No real DB change yet; Stage B will map these to the MongoDB `policies` document (embedded arrays). |
| Policy number (BR-POL-02) | Upper-cased, 4–20 letters/numbers/hyphens, **unique** (case-insensitive). A duplicate is blocked and names the existing owner. |
| Owner (BR-POL-01) | Must be an existing, non-archived **client**. Prospects must be converted first. |
| Beneficiaries (BR-POL-07) | Up to 5; whole-number shares; must total **exactly 100%**. (Only primary beneficiaries; contingent class not modelled yet.) |
| Status changes (BR-POL-03) | Only via "Change status", only along the allowed transitions. **Lapsed, Surrendered, Cancelled need a reason (≥ 5 chars)**, kept in history. |
| No auto-lapse (BR-SAFE-01) | Marking Lapsed requires the advisor to type `LAPSED`; the API also refuses without `confirmed: true`. Nothing in the system lapses a policy by itself. |
| Closed policies | Surrendered / Matured / Cancelled / Declined cannot be edited and have no further status moves. There is no hard delete; cancel instead. |
| Totals (BR-POL-04) | Only In force / Reinstated policies count toward client annual premium, dashboard Active Policies, anniversaries and premium tracking. |
| Premium schedule | A new In-force policy gets its **upcoming** installments only (next ~60 days, at least one). Past installments are never back-filled, so a newly registered policy is not instantly "overdue". Editing premium/mode updates unpaid future installments only. Recording payments belongs to the next module (Premium Payment Tracking); the policy page shows the schedule read-only. |
| Documents | Same upload rules as clients; metadata only in Stage A. |
| Client profile | "Add policy" opens the same form with the owner pre-filled and locked; hidden for prospects and archived clients. |

Shared fix found while testing: the **Drawer** re-ran its focus logic on every parent re-render, so focus could jump back to the first field while the advisor was typing (for example when a list finished loading). It now depends only on `open`. This also affects the Add/Edit client drawer, which benefits.

Tests: 237 passing (up from 198). New: policy form rules, status-transition table, mock Policies API (duplicates, prospects, beneficiaries, transitions, no-lapse-without-confirmation, client totals, dashboard count, documents), and UI flows (list, search, filter, register with server-side duplicate error, status change guard, closed policy, locked owner).

Known gaps: contingent beneficiaries, riders, payor-as-another-client (insured can be another person; payor is not recorded), policy transfer between owners, term/pay-term fields. Not visually verified in a browser.

## Stage A: mock data for every module (advisor request: "all the modules add mock data")
Seed data now exists for all 15 modules, generated deterministically relative to today (Asia/Manila) in `src/data/mock/seed.ts` and `src/data/mock/seedModules.ts`. Types are in `src/types/modules.ts`. The screens for the remaining modules are still built one at a time, with your approval after each; this step gives each of them realistic data to show.

| Module | Mock data |
|---|---|
| Clients / Birthdays / Anniversaries | 120 clients (96 active, 14 prospects, 10 inactive); 24 birthdays in the next 30 days; anniversaries come from policy issue dates |
| Policies / Premium Payments | ~170 policies, installments with a stable mix of paid, pending verification, partial, overdue and not yet due |
| Anticipated Lapses | Overdue installments at or past the 5-day threshold, plus follow-up history (call / SMS / email / visit, promised dates) |
| Policy Review | 36 reviews: completed, scheduled, to schedule, and some overdue |
| Policy Delivery | 14 recent policies across all four statuses; signed-document names (metadata only) |
| After Sales | 24 records (welcome call, thank-you, check-in, service request, beneficiary update, claim assistance), open and done |
| New Business | 16 applications across Submitted, Requirements, Underwriting, Approved, Issued, Declined, with requirement checklists |
| Sales Pipeline | 30 opportunities across all 8 stages |
| Tasks | 56 tasks (today, overdue, completed, upcoming) |
| Email Center | 8 templates; 27 drafts: 7 pending approval, 3 approved/scheduled, 14 sent (history), 2 rejected, 1 cancelled |
| Reports | Derived from the data above (nothing hardcoded) |
| Settings | Profile, automation rules (Phase 4 timings), lapse threshold 5, monthly target placeholder, 3 import jobs, 3 backups, audit log |

Rules kept: all contact details are synthetic (`@example.test`); no draft is sent without approval (sent drafts exist only as seeded history); the Settings "require approval" flag is always on.

Side effects you will notice: the sidebar/banner now show 7 pending approvals (was 0). `EmailDraft` gained optional `kind`, `body`, `templateId`, `scheduledFor`, `sentAt` and a `sent` status.

Tests: 245 passing (new seed-integrity tests: every record points at a real client/policy, ids are unique, each workflow module has a realistic status mix, results are deterministic). The default test timeout is now 20 s, because the longest jsdom typing tests took ~4 s alone and flaked under load.

## Stage A: all remaining modules built (advisor: "this is not working" — the sidebar modules were placeholders)
Every sidebar item now opens a working page on mock data. The "coming soon" placeholder was removed, and a test fails if any nav item lacks a real route.

| Module | What works (mock) | Rules enforced |
|---|---|---|
| Premium Payments | Summary tiles, status filter (incl. overdue + partial), search, sort, pagination, CSV export; record payment (amount, date, method, reference, receipt metadata); verify; remove unverified | No overpayment; no future dates; new payments start *unverified*; verified payments can't be deleted; a late premium never changes policy status (BR-PRM-06) |
| Birthdays & Anniversaries | Upcoming list grouped by day; range/month/type filters; "Prepare greeting" | Draft only, awaiting approval; one per person per occasion (BR-DUP); first anniversary = 1 year after issue (BR-POL-06) |
| Anticipated Lapses | Flagged policies with days unpaid, unpaid total, risk (anticipated / critical), last follow-up, promised date; log follow-up with history; prepare reminder; jump to payments | Flag only, never lapses anything (BR-SAFE-01); threshold from Settings (default 5); critical ≥ 24 days (31-day grace − 7, grace still to be confirmed) |
| Policy Review | Tabs (to schedule / scheduled / overdue / completed); schedule, complete with outcome, skip with reason, reopen | One open review per policy; dates today or later |
| Policy Delivery | For delivery → scheduled → delivered → signed & returned; signed file metadata | Steps in order; upload allowlist |
| After Sales | Open/overdue/done; add (client, optional policy, type, due date, notes), mark done, reopen, delete | Policy must belong to the client |
| New Business | Applications by stage with requirement checklist; move forward, decline, reopen | Approval needs every requirement; Issued needs Approved; forward-only |
| Pipeline | Drag-and-drop Kanban (8 stages) plus a keyboard-accessible "Move to" menu; add/delete; totals, weighted value, win rate | Closed lost needs a reason; probability follows the stage; optimistic move snaps back on error |
| Tasks | Today / overdue / upcoming / completed lists, filters, complete/reopen, reschedule, delete; month calendar | Reschedule only to today or later |
| Email Center | Approvals queue (bulk approve), approved/scheduled, sent history, rejected/cancelled; review and edit; compose to up to 50 clients with templates, placeholders, preview, schedule date; template management | **Nothing is sent without approval** (BR-SAFE-02); "Send" is simulated in Stage A; unknown placeholders rejected; policy placeholders need an active policy |
| Reports & Analytics | 3/6/12-month KPIs, sales vs target, collections, policies by status, pipeline by stage, top products; chart/table toggle; CSV exports | All figures computed from the data |
| Settings | Profile; monthly target (now also drives the dashboard); automation rules and lapse threshold; CSV client import with preview; import history; backup download (JSON); activity log; change password; sign out | Approval switch locked on; import never overwrites existing clients (duplicates skipped) |

Data fix: the seed left every old installment unpaid, so 185 of 207 in-force policies showed as anticipated lapses. Only a policy's latest past installment can now be unpaid / partial / unverified; 33 policies are flagged.

Accessibility fix: New Business rows could only be opened with a mouse; the applicant name is now a focusable button.

Not real yet (Stage B): emails are not actually sent; reminder rules are saved but nothing runs on a schedule; .xlsx import (CSV only for now; Excel users save as "CSV UTF-8"); restoring a backup; real password storage; file bytes for uploads.

Tests: 298 passing across 21 files (adds module API rules, CSV parser/templates, and a UI test for every new page). Typecheck clean, production build OK, dev server serves every page. Not visually checked in a browser.

## UI refresh: dark theme, calmer accent, centered sign-in (advisor request, 2026-11-28)
- **Dark theme everywhere.** Done centrally in `src/index.css` by remapping the color scales the components already use (slate, red, amber, emerald, sky, teal, plus the app's navy/gold scales), so every screen changed consistently. White surfaces now use a `surface` token. Native controls (date pickers, selects) render dark (`color-scheme: dark`), and there's no white flash on load.
- **Calmer color.** One soft rose accent (`#c9474f` buttons, `#e5646c` focus/links) replaces the loud brand red. It's used only for the main call-to-action, links, focus and active markers. Primary buttons are light-on-dark; everything else is neutral gray.
- **Sign-in and password reset:** a single centered card on a quiet background (soft glow + faint dot grid), brand above, disclaimer below.
- **Readability:** checked against WCAG; every text/background pair is at least 4.5:1 (muted text was raised to pass).
- **Charts:** a new dark-mode palette, validated with the dataviz checks on the dark surface (lightness, chroma, color-blind separation, contrast all pass). Charts skip their entry animation for people who turn on "reduce motion".
- **Fixes found while checking screenshots:** the monthly-target line on Reports was hidden whenever the target was above the tallest bar; the Pipeline-by-stage labels overlapped (now horizontal bars); teal tiles showed as bright white.
- **Test fix:** a seed test silently depended on today's date; it now uses the fixed test clock.

Checked with headless Chrome screenshots of the sign-in page, dashboard, reports, pipeline and an edit drawer. Not checked: a true phone-width capture (the headless browser can't go narrower than about 500px).

## Dark / light mode toggle (advisor request, 2026-11-28)
- A sun/moon button in the top bar (and the top-right corner of the sign-in page) switches between dark and light. The choice is saved on this device (`localStorage` key `advisordesk.theme`); the default is dark. A small script in `index.html` applies it before the first paint, so there's no flash.
- Implementation: `ThemeProvider` / `useTheme` (`src/context/ThemeContext.tsx`) sets `data-theme` on `<html>`. Dark values stay in `@theme`; light values override the same tokens under `:root[data-theme='light']` in `src/index.css`. Inputs now use a `field` token (white in light, recessed dark in dark).
- The sidebar stays dark in both modes (a deliberate, common pattern).
- Charts have a separate light palette (soft rose, blue, gold, teal), validated with the dataviz checks on white; `useChartTheme()` switches palettes with the theme.
- Readability: every light-mode text/background pair is at least 4.5:1 (WCAG AA).
- Tests: 301 passing (adds toggle, persistence and per-theme chart palette tests). Checked with screenshots of sign-in, dashboard and reports in both modes.

## Follow-up: the toggle now changes everything (advisor: "if light, all light; if dark, all dark")
- The sidebar now follows the theme too (new `sidebar` color token: white in light, dark in dark). The earlier "sidebar stays dark" choice is reversed.
- Bug fix: `cn()` only joined class names, so a component's own size/color could lose to a default (e.g. a filter dropdown's `w-48` lost to `w-full` and stretched across the page). `cn()` now uses `tailwind-merge` (new dependency, 3.3.1), so the later class wins. Covered by `src/lib/cn.test.ts`.
- Filter dropdowns size to their longest option (old widths kept as minimums); the "Rows per page" box is wider.
- Selected tab pills: white in light mode, gray in dark (`dark:` variant now follows the in-app toggle).
- Clients table: "Last contact" is hidden on screens narrower than 1536px so the row menu is no longer clipped.
- Tests: 303 passing. Checked with screenshots of Payments, Clients and Email in both modes.

## Dashboard cards and New Business requirements (advisor request, 2026-11-28)
**Dashboard:** removed the Pending Payments, Upcoming Renewals and Sales Performance cards; six cards remain (Total Clients, Active Policies, Total Premiums, Overdue Payments, Upcoming Birthdays, Tasks & Follow-ups). The figures still exist elsewhere: pending and verification on Premium Payments, anniversaries on Birthdays & Anniversaries, sales vs target on Reports. The API summary is unchanged.

**New Business requirements** (single source: `src/lib/newBusiness.ts`):
- **Proof of income removed** from the checklist, the sample data and new applications.
- **Medical exam results are conditional.** Each requirement now has `required`. The medical exam is *not needed* by default (healthy client): it shows "Not needed", can't be ticked, and does not block approval. The advisor switches it on with "Needs a medical exam" (on the New application form or in the application panel) when the client has a health condition or the insurer asks; then approval waits for it. Switching it off clears it.
- Rules: approval needs every *needed* requirement received (BR-NB-02); ticking a not-needed item is refused (BR-NB-04); closed applications can't change (BR-NB-01). Progress shows "received of needed".
- Sample data: every 4th applicant needs a medical exam; the rest are healthy.
- Tests: 307 passing (new API tests for both cases, a seed check, and a UI test for the switch).

## After Sales type rename and Client updates (advisor request, 2026-11-28)
**After Sales:** the follow-up type "Beneficiary update" is now **"Customer info update"** (key `customer_info_update`; sample data updated).

**Client updates** (Birthdays & Anniversaries → new "Client updates" tab; deep link `/birthdays?view=updates&compose=new`):
- Send one message with an optional picture to many clients at once: e.g. a fund value update or a holiday greeting.
- Compose: quick starters (Fund value update, Greeting), picture upload (JPG/PNG, max 5 MB, previewed), subject, message with `{{first_name}}` / `{{advisor_name}}`, recipients filtered by Clients / Prospects / both, search, and **Select all**. A live preview shows the email for the first selected client.
- Save as a draft, or "Send to N clients" → a confirmation dialog (the advisor's explicit approval, BR-SAFE-02) → sent. Sent updates are kept as history (view only; can't be edited or deleted).
- Rules (mock API `clientUpdates`): subject ≤ 150, message ≤ 5,000; only `{{first_name}}` and `{{advisor_name}}` are allowed (policy placeholders don't fit a message to many people); recipients must have an email and not be archived (max 1,000); sending needs `confirmed: true`.
- Stage A limits: sending is simulated (nothing leaves the computer); the picture is kept in memory only. Stage B: store the picture, send through the email provider with the picture embedded, and track bounces and unsubscribes.
- Sample data: a sent "Q3 2026 fund value update" and a draft Christmas greeting.
- Tests: 314 passing (API rules, the full select-all → picture → confirm → sent flow, picture type check, the After Sales rename).

## Rename (advisor request, 2026-11-28)
"Birthdays & Anniversaries" is now **"Greetings/Updates"** in the sidebar and page title. The address stays `/birthdays` so existing links and bookmarks keep working. Its two tabs are unchanged: "Birthdays & anniversaries" and "Client updates".

## Advisor name (advisor request, 2026-11-28)
The demo advisor is now **Danina Roselle Matulac** (`danina.matulac@advisor.ph`): greeting ("Good morning, Danina"), profile menu, Settings profile, email signatures (`{{advisor_name}}`) and the sign-in form. Initials now use first + last name ("DM" rather than "DR"); two-word client names are unaffected. Old docs/wireframes in phase3 still show the earlier placeholder name.

## Client since year, 2015 → today (advisor request, 2026-11-28)
Existing clients go back to 2015, but every new client was recorded as starting *today*.
- **Add/Edit client:** new "Client since" year dropdown (2026 … 2015, newest first) for clients (hidden for prospects). Stored as a date: an unchanged year keeps the exact date; the current year uses today; an older year uses January 1 (only the year is known). Shared helper: `src/lib/clientSince.ts`.
- **Clients list:** new "Client since" year filter (2015 → this year); each client shows "· since YYYY" under the name. The archive dropdown's "Current" is now "Not archived" (it was easy to confuse with a year).
- **API rules:** `clientSince` must be a valid date, not in the future, and not before 2015-01-01; prospects ignore it; converting a prospect still uses today.
- **Sample data:** existing clients now joined any time from early 2015 (recent joiners unchanged), so the dashboard's "vs. last month" and the last-12-months charts are unaffected.
- Tests: 325 passing (helper, API rules, add-with-2016, prospects have no field, filter by 2015).

## Correction: "Issue year", not "Client since" (advisor, 2026-11-28)
The advisor meant the **issue year** (year the policy was issued), shown as plain years.
- Clients page filter is now **"Issue year"** with options "Any issue year", 2026 … 2015 (plain years, no "Client since" wording). URL param `issued`. Rows show "· issued YYYY".
- Add/Edit client field is **"Issue year"** ("Year their first policy was issued"); messages say "issue year".
- Meaning: a client's issue year = the issue date of their **earliest policy** (stored in `clientSince`). Sample policies now go back to early 2015 (this/last month's sales unchanged), and each client's date is derived from their earliest policy. Registering an older policy for a client moves their issue year back.
- Side effect of the older sample policies: some installment patterns shifted, so the Anticipated Lapses count in the demo is now 27 (was 33).
- Tests: 327 passing (adds: issue year = earliest policy; older policy moves it back; dropdown shows plain years).

## Cleaner top bar and one-line client filters (advisor, 2026-11-28)
- **Clients filters fit on one line:** the separate "Not archived / Archived" box is gone. "Archived" is now a choice inside the **Status** dropdown (All statuses, Prospect, Active, Inactive, Archived). Dropdowns size to their text; the filter row no longer wraps on wide screens (`xl:flex-nowrap`). The search shows the short hint "Search clients…" (it still searches name, mobile, email and policy number; that full description is its accessible label via the new `searchLabel` prop).
- **Top bar:** search is a slim pill ("Search…", Ctrl K) with a soft fill instead of a boxed field; Quick Add is a compact rounded pill (smaller, no heavy shadow; the arrow turns when open); theme, bell and profile buttons are the same round 36px size.
- Tests: 328 passing (adds: "Archived" lives in Status and shows archived clients).

## Backend Phase 1: foundation (2026-11-28)
Decision change from the advisor: the backend uses **MySQL** (XAMPP), not MongoDB. Built in `backend/` (Laravel 13.44, PHP 8.4, Sanctum 4.5); the React app is unchanged except a dev proxy in `vite.config.ts` (`/api`, `/sanctum` → `127.0.0.1:8000`).
- Database `financial_advisor_crm` created on XAMPP's MariaDB 10.11.19; 14 migrations → 39 InnoDB tables, utf8mb4, 44 foreign keys; no data inserted (seeder intentionally empty).
- API `/api/v1`: health + auth (login, me, logout, forgot/reset password, change password); standard success/error envelopes matching the frontend's ApiError; CORS for the React app; security headers; rate limits; ownership authorization; encrypted sensitive fields.
- Verified: 37 backend tests (in-memory DB), live HTTP checks against MySQL (incl. a full sign-in round trip with a temporary account that was then removed), frontend 328 tests + build.
- Docs: `docs/backend/01-DATABASE-ARCHITECTURE.md`, `docs/backend/02-PHASE1-SETUP-AND-API.md`.

## 2026-11-28 — Phase 2: frontend connected to the Laravel API (MySQL)
- Backend: 111 `/api/v1` routes for every module (services in `backend/app/Services`, controllers in `backend/app/Http/Controllers/Api/V1`), porting the mock business rules. No new tables or migrations.
- Frontend: live adapters (`src/services/adapters/live`), `npm run dev` now uses the real API (`.env.development`), `npm run dev:demo` keeps the offline demo. Login page hides the demo hint/email in live mode; "Demo mode" notices now describe the real limits in live mode.
- Errors: the API's `data` (e.g. duplicate matches) now reaches the forms; a 401 signs out and clears cached data.
- Tests: backend 63 (667 assertions, incl. data isolation between advisors), frontend 333, live smoke test 47/47 against MySQL (temporary account removed afterwards).
- See `docs/backend/03-PHASE2-API-INTEGRATION.md`.

## 2026-11-29 — Policy Information Report fields (from the advisor's sample PRISM report)
- Policy: plan code, policy effective date, branch, plan currency, premium status, paid-to date, single premium, net cash value, accumulated dividend, dividend option, non-forfeiture status, "values as of" date; payment method "Token payment".
- Plan details: riders (code, description, sum assured, contract status, premium status). Fund details: fund, unit balance, unit price, price date, fund value (blank value = units × price).
- Beneficiaries: birth date, designation (primary/secondary), revocable/irrevocable; up to 10; primary shares total 100% and secondary shares (when any) total 100%.
- Client: separate mailing address ("same as residence" by default).
- Additive migration `2026_11_29_100000_add_prism_policy_details` (applied to MySQL with `migrate`; no data changed). Backend 65 tests, frontend 335 tests passing.

## 2026-11-29 — Rolling premium schedule (advisor's rule)
- A policy's schedule shows ONE upcoming installment. When it passes its due date unpaid, it stays (Overdue) and the next one is added. Earlier installments are not back-filled.
- The schedule is topped up whenever data is loaded (dashboard, policies, payments, lapses, client profile), so it no longer stops after the first ~60 days. Lapsed/closed policies get no new installments.
- Existing rows are never deleted. Backend 67 tests, frontend 335 tests passing.
- Follow-up: extra future installments made by the old 60-day rule are removed when nothing is recorded on them (no payment, follow-up or email draft).
- A payment always settles the oldest unpaid installment of the policy first (e.g. paid Dec 11 → goes to the overdue Nov 28 premium). Backend 69 tests passing.

## 2026-11-29 — Import from PDF (Policy Information Report)
- Policies → "Import PDF": choose a PRISM Policy Information Report; it is read in the browser (pdf.js text layer, else OCR with tesseract.js using the engine in public/ocr — offline, the PDF is never uploaded), shown in a preview (warnings, client match, editable key fields, riders, funds, beneficiaries), then saved.
- The report's values are drawn as shapes (no text layer), so OCR is used. OCR quirks are corrected (":" misread, "INFORCE", a unit price missing its decimal — recomputed from fund value ÷ units and flagged).
- POST /api/v1/policies/import: one transaction; existing client (by choice) or new client tagged "Imported" / "Needs birth date" / "Needs contact details"; same policy number → updated; status as on the report.
- The insurer's paid-to date anchors the premium schedule (premiums from it on are unpaid); a newer report settles older open installments (kept as history).
- scripts/copy-ocr-assets.mjs runs before dev/build. Backend 73 tests, frontend 343 tests passing.
- Follow-up: "Import PDF" is also on the Clients page (opens the client's profile after saving). The preview asks for the Policy Delivery state: "Already delivered" (default for policies issued over 60 days ago) or "For delivery". Backend 74 tests, frontend 343 tests passing.

## 2026-11-29 — PRULink Peso Fund prices → estimated fund value today
- New table `fund_prices` (additive migration). FundPriceService reads the "PRULink Peso Funds" table of Pru Life UK's public fund prices page (Dollar Funds ignored, per the advisor), at most every 6 hours when the app is used, plus `php artisan funds:refresh` (scheduled weekdays 13:00 Manila when the scheduler runs). TLS verified with the Windows certificate store.
- Policy page → Fund details: report value + latest price (with daily change) + estimated value today (units from the report × latest price), "Update prices" button. The insurer's report stays the official value.
- GET /api/v1/fund-prices, POST /api/v1/fund-prices/refresh. Backend 78 tests, frontend 344 tests passing.
- Follow-up (same day): per the advisor, no estimated values. The policy page shows the report's fund values only. New page **Fund Prices** (sidebar, Book of Business) shows the "Daily Unit Prices — PRULink Peso Funds" table like Pru Life UK's page (two dates, daily change, Conservative / Moderate / Aggressive, website order); Dollar Funds excluded. Updates itself (server checks the website when the data is 6+ hours old, the page re-checks hourly, `funds:refresh` scheduled weekdays 13:00) plus "Update now". Additive migration adds `fund_prices.position`. Backend 79 tests, frontend 344 tests passing.
- Follow-up: the policy page shows "Fund value as of <the day it is opened>" = units from the last Policy Information Report × the latest PRULink Peso Fund price, next to the report values (per fund: report value, latest unit price with daily change, value today). Opening a policy also refreshes the prices when they are old. Backend 80 tests, frontend 344 tests passing.

## 2026-11-30 — Automatic fund value for PRULink Assurance Account Plus
- FundProjectionService: Regular Premium Allocation Schedule (year 1: 0%, years 2–3: 50%, year 4+: 100%) by policy year from the issue date. Value today = (report units + units bought by premiums paid since the report, split like the report's fund values, at the fund's price on the payment day) × latest PRULink Peso price. Projection at 4% / 8% / 10% for 1, 2, 3, 5, 10, 15, 20 years (premiums continue; monthly charges NOT deducted — shown on the page, per the advisor's choice).
- Policy page: Fund details shows units added since the report; new "Fund value projection" card. Other plans keep units × latest price. More plans: add their schedule to FundProjectionService::SCHEDULES. Backend 82 tests, frontend 344 tests passing.
- Follow-up: PRULink Elite Series (Elite 5 / 7 / 10 / 15) allocation schedules added, matched from the plan name (policy years 1–4 per the advisor's table, 100% from year 5). The number is the premium paying term: the projection stops adding premiums after it. Backend 84 tests passing.

## 2026-11-30 — More accurate PDF reading (Import PDF)
- After the page OCR, the free-text fields (policy owner, insured, plan description, branch, mailing and residence address) are re-read one by one: the value strip is rendered again at 6× and read as a single line. Fixes misreads like "B4 L12" → "B4112". Checked in Chrome on three real reports: every name, plan, branch and address correct. ~5–7 s per report. Frontend 347 tests passing.

## 2026-11-30 — Monthly charges in the fund value projection (Option 3 + 4)
- Settings → Profile & targets → "Fund projection charges": an estimated monthly charge per plan (% of the annual premium a year, or ₱ a month). Used until a client has two reports.
- Every report's fund details are kept (`policy_fund_snapshots`, additive migration; existing policies got one snapshot). With two reports of the same policy ≥ 4 weeks apart, the client's own monthly charge = old units at the new prices + premiums invested between the paid-to dates − new fund value, per month.
- The charge is deducted from the value today (since the report) and from every projected year; the projection card says where it comes from. Backend 86 tests, frontend 347 tests passing.
- Follow-up: PRULink Assurance Account Plus charges from its contract (Important Illustration Notes): insurance charge ₱1.56 per ₱1,000 of the sum assured a year (starting rate; the contract says it rises with attained age — table not provided) + policy fee ₱33.33 a month, deducted monthly; Annual Management Charge per fund (weighted by the fund split) taken from the projected growth rates. Order: client's two reports → contract → Settings estimate (plans without contract details) → none. Not modelled (no data): age-based insurance rates, rider charges, loyalty bonus, top-ups, withdrawals. Backend 86, frontend 347 tests passing.
- Follow-up: PRULink Elite Protector 10 contract added: allocation 50/70/95/95/100%, insurance charge from ₱10.17 per ₱1,000 of the sum assured a year, policy fee ₱33.33 a month while paying and ₱16.67 after the 10-year paying period, same AMC table (shared constant). Elite 10 no longer needs a Settings estimate. Backend 87 tests passing.

## 2026-11-30 — Phase 3: frontend ↔ Laravel ↔ MySQL verification
- Most of the Phase 3 prompt was already delivered in Phase 2 (every module on the live API). Phase 3 verified it end to end on MySQL and filled the gaps; parts of the prompt that did not match this system were adapted (kept the existing fetch client instead of Axios, Sanctum cookie session instead of tokens, archive-first delete, existing dashboard cards).
- Clients: **Delete permanently** (profile → More actions, only for archived clients, with a confirmation dialog). `DELETE /api/v1/clients/{id}`: refused (409, BR-CLI-05) unless the client is archived and has no policies or New Business cases, so policy, premium and payment history is never lost; removes notes, dependents, tags, document records, opportunities, reviews and emails; tasks and activity keep a null client; written to the audit log.
- Client form: server errors on nested fields (`address.zip`, `address.line1`, `mailingAddress.zip`, `mailingAddress.line1`) now show under the right inputs (before, only `clientSince` was mapped).
- Logging: business-rule refusals (duplicate client, send before approval…) are no longer written to laravel.log as errors; automated test runs no longer write to laravel.log (LOG_CHANNEL=null in phpunit.xml).
- Verified live (temporary advisor + made-up data, deleted afterwards): 79/79 API checks against MySQL and 22/22 browser checks in Chrome (login, 19 pages, refresh, expired session → login, 0 console errors). Backend 88 tests, frontend 348 tests passing; build OK.

## 2026-12-01 — Backend fixes after Phase 3 (security, start-up, files, backups, email)
- **Security:** the app uses its own MySQL account (`advisordesk`, rights on the CRM database and on temporary `advisordesk_*` databases only); `root` and `pma` have passwords; phpMyAdmin asks for a login; `APP_DEBUG=false`. Passwords are in `C:\xampp\AdvisorDesk-passwords.txt` (outside the project, not synced). Logs rotate daily (30 days).
- **Start / stop:** `start-advisordesk.bat` starts MySQL (if off), the API, the scheduler and the app without windows; `stop-advisordesk.bat`; `autostart-on.bat` / `autostart-off.bat` to start with Windows (`scripts/advisordesk.ps1`).
- **Data:** OCR misreads from the first imports corrected (mailing addresses, "PRUIlink" fund names); imported plan names keep Pru's spelling ("PRULink …").
- **Files:** documents, policy documents, payment receipts and signed delivery forms are stored privately (`storage/app/private/documents/<advisor>/`), checked by content (PDF/JPG/PNG/DOCX magic numbers), opened through `GET /api/v1/documents/{id}/file` by their owner only, and removed with their record.
- **Clients:** "Delete permanently" for archived clients without policies or New Business cases (`DELETE /api/v1/clients/{id}`).
- **Backups:** full backups (database + stored files, one .zip) once a day while the computer is on, newest 14 kept (`php artisan backup:run|list|verify|restore`). Every Sunday `backup:verify` proves the newest backup restores. `restore-backup.bat` restores one after typing RESTORE: the backup is loaded into a new temporary database and checked first, the current data is backed up, then all tables are swapped in one atomic RENAME (no live table is dropped — on this PC InnoDB sometimes cannot delete dropped table files).
- **Password reset:** new page `/reset-password` (the link in the reset email); tested end to end.
- **Email delivery:** approved emails and client updates are really sent through Laravel Mail (from the mail account, under the advisor's name, replies to the advisor; client updates personalised per client with the picture attached). A failed send keeps the email approved. Still only after approval (BR-SAFE-02). `/system/status` reports `emailDelivery`; the Email Center and Client Updates notices follow it.
- **To turn on real email** (e.g. Gmail with an app password), set in `backend/.env`: `MAIL_MAILER=smtp`, `MAIL_HOST=smtp.gmail.com`, `MAIL_PORT=587`, `MAIL_USERNAME=<address>`, `MAIL_PASSWORD=<app password>`, `MAIL_FROM_ADDRESS=<address>`. Until then (`MAIL_MAILER=log`) emails are written to the log only.
- Backend 96 tests, frontend 350 tests passing; build OK.

## 2026-12-01 — Ready for Hostinger (deployment)
- Laravel now serves the built app from the same address as the API (`routes/web.php` → `public/spa.html` for every page address; API, Sanctum and `/up` untouched). `public/.htaccess` added (Laravel rules, HTTPS-only, hidden files blocked, long cache for hashed assets). Production forces `https://` links.
- Linux-ready: the Windows-only certificate option of the fund prices fetch applies on Windows only; mysqldump/mysql default to `/usr/bin` on Linux.
- `scripts/build-deploy.mjs` builds `deploy/advisordesk-deploy-<date>.zip` (app built, `composer --no-dev`, production `.env` from `backend/.env.hostinger.example` with this computer's APP_KEY — client notes and income bands are encrypted with it). `--with-data` also exports the database for phpMyAdmin; `--update` makes an update package without `.env` and `storage/`. `deploy/` and `tools/` are git-ignored.
- Step-by-step guide: `docs/deploy/HOSTINGER.md` (database, upload, `public_html` link, `.env`, cron for the scheduler, Hostinger mailbox, backups — on web hosting restores use Hostinger's backups).
- Verified by running the package itself in production mode on a copy of the data: sign-in, all 19 pages, refresh, expired session → sign-in, 0 console errors; `.env` not reachable; config/route/view caches work. Found and fixed on the way: the page's `Referrer-Policy: no-referrer` stopped Sanctum from recognising the app's own GET requests (now `same-origin`).

## 2026-12-01 — Automation (daily reminders, greetings and tasks)
- `AutomationService` + `php artisan automation:run`, scheduled every hour 06:00–21:00 Manila (the first run of the day does the work; later runs only catch up). Driven by Settings → Automation:
  - Birthdays / anniversaries: a greeting draft from the first reminder day (e.g. 7 days before); no email → a "call or message" task.
  - Premium reminders: a reminder draft at each reminder day before the due date (30/15/7/0) while unpaid, never stacked on one still waiting for approval; no email → task. Auto-debit: no client reminder, a "check the auto-debit" task 2 days after the due date.
  - Overdue at the lapse threshold: one High follow-up task per policy (all its unpaid premiums, oldest due date) and a past-due reminder draft. The policy status is never changed (BR-SAFE-01).
  - Policy reviews: a task from the first reminder day before the review date.
  - Paid premiums: their waiting reminder drafts are cancelled. Approved emails scheduled for today or earlier are sent.
- Only drafts (pending approval), tasks and the advisor-approved scheduled sends — nothing is sent without approval (BR-SAFE-02). Every output is recorded in the new `automation_logs` table under a unique key, so re-running never repeats anything (BR-DUP-02). Additive migration also adds `advisor_settings.automation_paused`.
- Settings → Automation: "Daily automation" card with **Pause all automation**, **Run now** and the last run's summary; the paused banner now follows the real setting. API: `GET /settings/automation/status`, `POST /settings/automation/run`, `POST /settings/automation/pause`.
- Previewed on a copy of the real data (1 draft, 5 tasks; a second run created nothing). Backend 104 tests, frontend 351 tests passing; build OK.

## 2026-12-01 — Email conversations (client replies + answering from AdvisorDesk)
- Outgoing emails get their own Message-ID (stored with a thread key). Every 5 minutes (in-process job, works on Hostinger) the advisor's Gmail is read **read-only** (EXAMINE + BODY.PEEK over a TLS socket — no PHP imap extension): only messages that arrived after the first check are looked at, and only **replies to emails sent from AdvisorDesk** (matched by In-Reply-To/References) are kept. Personal mail, own mail, bounces and out-of-office replies are never stored. Nothing in Gmail changes.
- Replies are stored as text (quoted earlier message separated; HTML turned into text; attachment names only) in `email_replies` (additive migration; also `email_messages.message_id/in_reply_to/references/thread_key` and `advisor_settings.imap_*`).
- Email Center → **Replies** tab (unread dots, Check now, mailbox status); client profile → **Emails** tab (conversations as a chat, newest first; opening marks replies read in AdvisorDesk); banner, sidebar badge and bell notification for new replies.
- **Reply** from AdvisorDesk in the same thread (In-Reply-To/References): Send now (the advisor's own Send is the approval, with a confirmation) or Save as draft / schedule.
- Scheduled jobs now run in-process (Schedule::call) because Hostinger disables proc_open; backups fall back to a PHP-made SQL dump there.
- Backend 111 tests, frontend 355 tests passing; checked read-only against the real Gmail mailbox.
