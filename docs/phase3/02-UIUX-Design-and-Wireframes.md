# 2 & 3. UI/UX Design Specifications and Wireframes

## 2.1 Design principles
1. **Calm authority:** a premium, quiet interface that conveys trust. Navy structure, gold used sparingly for primary emphasis, plenty of white space.
2. **Action first:** the advisor opens the app to see *what to do today*; every list row has its next action one click away.
3. **Safe by default:** outward-facing and irreversible actions (send email, mark lapsed, delete, import commit) always show a clear confirmation with consequences.
4. **Consistent patterns:** one table, filter bar, form, drawer and modal pattern across all 14 modules.
5. **Honest status:** derived or advisor-recorded states are labeled as such; the "independent tool" disclaimer is visible in the footer/About.

## 2.2 Visual system (design tokens)

| Token | Value | Use |
|---|---|---|
| `navy-900` | `#0C1F3D` | Sidebar, headings on dark |
| `navy-800` | `#10284F` | Primary buttons |
| `navy-500` | `#1F4E9C` | Links, focus, primary chart series |
| `navy-50` | `#EEF3FA` | Selected rows, icon chips |
| `gold-400` | `#D4A62A` | Accent buttons (Quick Add), active-nav marker |
| `gold-500` | `#B8871A` | Gold text/lines (3:1+ on white) |
| `canvas` | `#F4F6F9` | App background |
| `line` | `#E4E8EE` | Borders, dividers |
| Text | `slate-900 / 600 / 400` | Primary / secondary / muted |
| Success / Warning / Danger / Info | `emerald-600 / amber-600 / red-600 / sky-600` | Status only, always with icon + label |
| Chart series (validated order) | `#1F4E9C, #B8871A, #2AA198, #C2553A`, other `#94A3B8` | Categorical; sequential navy ramp for magnitude |

**Typography:** Inter (400/500/600/700). Scale: Page title 24/32 semibold · Section 18/28 · Card title 15/22 semibold · Body 14/22 · Table 13.5/20 · Caption 12/16 · Numeric KPIs 28/32 semibold with tabular figures.
**Shape & depth:** radius 8 (inputs/buttons), 16 (cards), 24 (hero modals); card `border #E4E8EE` + shadow `0 1px 2px rgba(16,40,79,.04)`; popovers `0 10px 30px -8px rgba(16,40,79,.22)`.
**Spacing:** 4-px grid; page gutter 16 (mobile) / 24 (tablet) / 32 (desktop); card padding 20; section gap 24.
**Motion:** 150–220 ms ease-out; respects `prefers-reduced-motion`.
**Iconography:** Lucide, 18 px in nav, 16 px in controls, 1.75 stroke.
**Dark mode:** not in v1 (tokens defined as CSS variables so it can be added).

## 2.3 Application shell

### Responsive breakpoints
| Breakpoint | Behavior |
|---|---|
| < 640 (phone) | Sidebar becomes slide-in drawer; single column; tables → cards; Quick Add shows icon only; search collapses to icon → full-width overlay |
| 640–1023 (tablet) | Drawer sidebar; 2-column grids |
| ≥ 1024 (desktop) | Fixed sidebar 256 px (collapsible to 72 px icon rail); 3–4 column grids; max content width 1400 |

### Sidebar (navy-900)
```
┌────────────────────────┐
│ ◆ AdvisorDesk          │  logo + product name (gold mark)
│   Financial Advisor CRM│
├────────────────────────┤
│ OVERVIEW               │
│ ▌ Dashboard            │  active: white/8% bg, gold 3px left bar, gold icon
│ BOOK OF BUSINESS       │
│   Clients              │
│   Policies             │
│   Birthdays & Anniv.   │
│   Anticipated Lapses ④ │  count badge (gold tint)
│ SERVICING              │
│   Policy Review        │
│   Policy Delivery      │
│   After Sales          │
│ SALES                  │
│   New Business         │
│   Pipeline             │
│ WORKSPACE              │
│   Tasks            ⑦   │
│   Email Center     ②   │  pending approvals
│   Reports & Analytics  │
│   Settings             │
├────────────────────────┤
│ « Collapse             │
└────────────────────────┘
```
Collapsed rail: icons only, tooltips on hover, dot badges. State persisted per device.

### Top navigation (white, 64 px, blurred sticky)
```
[☰ mobile] [ 🔍 Search clients, policies, tasks…        Ctrl K ]   [ + Quick Add ▾ ] [🔔 3] │ (AV) Andrea V. ▾
```
- **Search:** grouped results (Clients / Policies / Tasks), arrow-key navigation, recent searches.
- **Quick Add (gold):** menu → New client · New prospect · New task · New appointment · Register policy · Compose email.
- **Notifications:** popover 380 px, tabs All/Unread, item icon by kind, mark read, mark all, dismiss, deep links.
- **Profile dropdown:** name, email, agent code; My Profile, Settings, Help, **Log out** (confirmation modal).
- **Global banners (below top bar):** "Automation paused" (amber), "Offline/reconnecting", "Emails pending approval: N → Review" (navy).

## 2.4 Shared UI patterns

### Page template
```
Page title                                  [Secondary action] [Primary action]
Subtitle / context · last updated
────────────────────────────────────────────────────────────────────────────
[Filter bar: search · filter chips · date range · "Clear" · saved views]   [Export] [Columns]
[Summary strip (optional KPIs)]
[Content: table | board | calendar | cards]
[Pagination: 25 ▾  ‹ 1 2 3 ›  Showing 1–25 of 132]
```

### Tables
Sticky header; row hover; selectable rows with a bulk action bar (slides up: "3 selected · Add tag · Create task · Prepare email · Export · ✕"); column sorting; density 44 px rows; first column = entity link with avatar/initials; status badges (icon + label); row actions in a `⋯` menu and a primary inline action; empty state with illustration-free icon and CTA; skeleton rows while loading; mobile: card list with key fields.

### Forms
Single-column on mobile, 2-column on ≥ 640; label above input; required asterisk; helper text; inline validation on blur and on submit, error under field with icon; first error focused; Save/Cancel footer sticky in drawers/modals; unsaved-changes guard; masked inputs for PH mobile; date inputs with `min`/`max` rules from the SRS; money inputs formatted `₱` with centavo precision; `Esc` closes; `Ctrl+Enter` saves.

### Modals / drawers
| Type | Use |
|---|---|
| Modal (sm 384 / md 512 / lg 672) | Quick Add, confirmations, record payment, log contact, move opportunity prompts |
| Right drawer (480–560) | Create/edit with long forms (client, policy, task), email preview |
| Confirm dialog | Destructive/outward actions: states what happens, what is **not** affected; dangerous actions require typed confirmation (`LAPSED`, client name for permanent delete) |
| Toasts | Bottom-right, 4 s, with Undo for archive/complete where applicable |

### Status badges (always icon + text)
Active/In Force (emerald) · Pending (amber) · Overdue/Critical (red) · Anticipated (orange-red) · Watch (amber outline) · Draft (slate) · Awaiting approval (navy) · Sent/Completed (emerald) · Lapsed (red solid, only when advisor-set).

### Accessibility
Focus ring gold 2 px; skip-to-content link; landmarks; labelled controls; `aria-live` toasts; table captions; chart table alternates; Kanban Move menu; colour never sole indicator; targets ≥ 44 px on touch.

---
## 2.5 Wireframes and page specifications

Legend: `[ ]` button · `( )` input · `▾` select · `●` selected · `⋯` row menu · `░` chart/graphic · `⚑` flag.

### 2.5.0 Login (public)
```
┌───────────────────────────────┬─────────────────────────────┐
│ navy-900 panel                │   Welcome back              │
│ ◆ AdvisorDesk                 │   Sign in to your workspace │
│                               │   Email    (______________) │
│ "Know every client.           │   Password (______________) │
│  Never miss a moment          │   [x] Keep me signed in     │
│  that matters."               │   [        Sign in        ] │
│                               │   Forgot password?          │
│ Independent productivity tool │   2FA code (if enabled)     │
│ — not an official Pru Life UK │                             │
│ system.                       │                             │
└───────────────────────────────┴─────────────────────────────┘
```
Mobile: single panel. States: loading, invalid credentials (generic), locked (countdown), 2FA step.

### 2.5.1 Dashboard (Module 1)
```
Good morning, Andrea · Tuesday, 25 November 2026            [+Client][+Task][Schedule] [↻]
┌────────┬────────┬────────┬────────┐   KPI cards: Total Clients · Active Policies ·
│Clients │Policies│Birthd. │Anniv.  │   Upcoming Birthdays · Upcoming Anniversaries ·
│ 248 ▲12│ 412 ▲14│ 9  ▲2  │ 14 ▲3  │   Anticipated Lapses · Pending After Sales ·
├────────┼────────┼────────┼────────┤   Active Prospects · Open Opportunities
│Lapses 6│AfterSl.│Prospect│Opport. │   (each: icon chip, value, delta vs prior, link)
│  ▼3    │ 11 ▲3  │ 37 ▲6  │ 23 ▼2  │
└────────┴────────┴────────┴────────┘
┌ Today's Tasks ┐┌ Overdue Tasks ┐┌ Upcoming Events ┐   checkbox rows, quick reschedule/delete
│☐ Call M. Santos││☐ Missing docs  ││🎂 P. Reyes  Tmrw │
│☐ Deliver policy││☐ Grace reminder││📅 5th anniv. +2d │
└────────────────┘└────────────────┘└─────────────────┘
┌ Client Growth (area) ┐┌ Monthly Sales vs Target (bars+line)┐   chart/table toggle on each
┌ Policy Distribution (donut)┐┌ Task Completion (stacked weekly) ┐
┌ Sales Pipeline Overview (horizontal bars + stage ₱ list)  [Open pipeline →] ┐
┌ Upcoming Premium Payments (client, product, ₱, due badge, 🔔 remind) ┐┌ Recent Activities (timeline) ┐
(+ "Pending email approvals: 3 → Review" strip when applicable)
```
States: skeleton cards, partial failure per widget (retry), empty tips.

### 2.5.2 Clients — list (Module 2)
```
Clients                                             [Import] [Export]  [+ Add Client]
(🔍 name, phone, email, policy no.)  Status▾ Tag▾ Birth month▾ Has policy▾ Source▾ City▾  [Clear]
☐ Name            Status   Phone          Email            Policies  Annual prem.  Next bday   Last contact  ⋯
☐ (MS) M. Santos  ●Client  0917 123 4567  m@…              3         ₱86,400       Mar 14      12 days ago   ⋯
☐ (BR) B. Navarro ○Prospect 0918 …        b@…              0         —             Aug 02      Today         ⋯
Bulk bar on select: [Add tag][Create task][Prepare email][Export]
```
Row click → profile. Add/edit in right drawer.

### 2.5.3 Client profile
```
← Clients
(MS) Maria Santos  ●Client  [VIP][Referral]      [Edit] [+Policy] [+Task] [✉ Email] [⋯ Archive/Merge]
Age 38 · Client since Mar 2019 · Last contact 12 days ago
┌ Summary (left 2/3) ───────────────────────────┐┌ Contact card (right 1/3) ┐
│ Policies 3 · In Force 3 · Annual premium ₱86,400││ 📞 0917 123 4567 (primary)│
│ Next birthday: Mar 14 (in 109 d)                ││ ✉ maria@…   [valid]       │
│ Next anniversary: PL-1022718 · Feb 02           ││ 📍 Makati City            │
│ Next review due: Jan 2027  [Schedule]           ││ Preferred name: Mia       │
└─────────────────────────────────────────────────┘│ ☑ Emails allowed          │
Tabs: Overview | Policies | Opportunities | Tasks | Emails | Notes | Timeline
 Timeline: ● Note · ● Contact (call, promised pay Fri) · ● Email sent · ● Status change … [+ Add note] [Log contact]
Family: Spouse – Jose Santos (link) · Beneficiary of – …
```

### 2.5.4 Add/Edit client (drawer)
```
New client                                              ✕
Type  (● Prospect ○ Client)
First name* (_______)  Last name* (_______)
Middle (____) Suffix (__) Nickname (____)
Birth date (YYYY-MM-DD)   Sex ▾   Civil status ▾
Mobile* (09__ ___ ____)  [+ add]   Email (________)  [+ add]   ← one of mobile/email required
Address line (____) City (___) Province (___) ZIP (____)
Occupation (____) Employer (____)   Source ▾ (detail)   Tags (chips)
Notes (textarea)
⚠ Possible duplicate: Maria Santos · 0917 123 4567  [Open existing] [Create anyway]
                                     [Cancel] [Save client]
```

### 2.5.5 Policies — list & detail (Module 3)
```
Policies                                   [Import] [Export] [+ Register Policy]
(🔍 policy no., client, product)  Status▾ Type▾ Mode▾ Due range▾ Issue year▾
Policy No.   Client        Product                Status      Premium/Mode        Next due     ⋯
PL-1022718   M. Santos     PRULink …              ●In Force   ₱36,000 / Annual    Feb 02 (3d)  ⋯
PL-1029384   C. Bautista   …                      ⚑Overdue 3d ₱4,850 / Monthly    Nov 22       ⋯
```
Detail: header (number, status badge, owner link) + tabs **Overview** (coverage, riders, beneficiaries with % bar), **Premiums** (schedule table with Paid/Upcoming/Overdue, `[Record payment]`), **Service** (delivery, reviews, after-sales), **Status history**, **Timeline**. `[Change status ▾]` opens modal; Lapsed requires typed confirmation.
Register form (drawer, sectioned): Owner & insured → Product → Dates → Premium & mode → Riders (repeater) → Beneficiaries (repeater with 100% meter) → Notes/links.

### 2.5.6 Birthdays & Anniversaries (Module 4)
```
Birthdays & Anniversaries      [List | Calendar]   Range: Today | 7d | ●30d | Month ▾
Type▾ Status▾ Tag▾            [Prepare greetings for selected (3)]
☐ 🎂 Patricia Reyes   turns 42    Tomorrow  ● Upcoming        [Prepare] [Greeted] [Skip] [Snooze]
☐ 📅 M. Santos · PL-1022718  5th anniversary  In 2 d  ✉ Draft awaiting approval  [Review draft]
☐ 🎂 K. Lim           turns 35    Dec 01    ✔ Sent
```
Calendar view: month grid with dots (gold = birthday, navy = anniversary); day click → side panel list.

### 2.5.7 Anticipated Lapses (Module 5)
```
Anticipated Lapses                                   (ⓘ Flags only — policies are never lapsed automatically)
┌ Watch 3 · ₱8,400 ┐┌ Anticipated 6 · ₱61,350 ┐┌ Critical 2 · ₱27,900 ┐   summary bar (clickable filters)
Level▾ Product▾ Days overdue▾ Contacted▾
Client / Policy        Due        Overdue  Amount    Grace left  Level         Last contact  Actions
C. Bautista PL-1029384 Nov 22     3 d      ₱4,850    28 d        ⚑Anticipated  —             [Log contact][Record payment][⋯]
```
Row ⋯: Prepare reminder · Promise to pay · Dismiss… · **Mark policy lapsed…** (danger, typed confirmation). Detail drawer shows contact log and installment history.

### 2.5.8 Policy Review (Module 6)
```
Policy Review     [List | Calendar]          [+ Schedule review]
Tabs: Suggested (5) | Scheduled (3) | Completed | Missed (1)
Client            Last review   Due        Policies   Action
M. Santos         Nov 2025      Nov 2026   3          [Schedule]
Review detail: date/time, mode, agenda · Checklist ☐ coverage ☐ beneficiaries ☐ contact details …
Outcome: notes, recommendations, next review date, [Create opportunity] [Create tasks] [Complete review]
```

### 2.5.9 Policy Delivery (Module 7)
```
Policy Delivery      Status▾ Overdue only ☐
Policy       Client      Issued    Status            Scheduled  Method     Free-look ends  Action
PL-1036621   K. Lim      Nov 20    ⚠Ready (5d)       Nov 27     In person  —               [Schedule][Mark delivered]
Mark delivered (modal): Delivered date* · Recipient · Method · Checklist ☑ contract ☑ riders explained ☑ free-look explained
  → "This will start the After Sales sequence (5 touchpoints) and offer a thank-you email draft."
```

### 2.5.10 After Sales (Module 8)
```
After Sales      [Requests | Touchpoints]       [+ New request]
Status▾ Type▾ Priority▾ Overdue▾
Type               Client      Policy       Due       Status           ⋯
Beneficiary change L. Fernandez PL-1018840  Nov 28    ◔ Waiting client [Update][Complete]
Detail drawer: timeline, requirements checklist, reference no., outcome (required to close), [Draft client update]
```

### 2.5.11 New Business (Module 9)
```
New Business    Tabs: Prospects | Applications        [+ Add prospect] [+ Application]
Prospects: Name · Source · Interest · Est. APE · Status · Next follow-up · Last contact · ⋯
Applications: Client · Product · Premium · Submitted · Status · Requirements 4/6 ▮▮▮▮▯▯ · ⋯
Application detail: requirement checklist table (Missing / Received / Waived, due dates), underwriting notes,
  status stepper Draft → Requirements → Submitted → Under review → Approved → Issued   [Register policy] when Issued
```

### 2.5.12 Pipeline Kanban (Module 10)
```
Pipeline       (🔍) Product▾  Value▾  Stale ☐            Forecast: ₱1.8M · weighted ₱0.9M     [+ Opportunity]
┌ Lead 14 ₱840K ┐┌ Contacted 9 ┐┌ Needs Analysis 6 ┐┌ Proposal 5 ┐┌ Application 3 ┐┌ Issued 4 ┐  → Won ✔ / Lost ✖ drop zones
│┌─────────────┐││             ││                  ││            ││               ││          │
││R. Mendoza   │││ cards:      ││                  ││            ││               ││          │
││₱120,000 60% │││ client,     ││                  ││            ││               ││          │
││⏱ 12 d · 📅  │││ title, APE, ││                  ││            ││               ││          │
││ ⋯ Move to…  │││ probability,││                  ││            ││               ││          │
│└─────────────┘││ age, next   ││                  ││            ││               ││          │
```
Drag to move (dnd-kit; keyboard: Space to lift, arrows, Space to drop); `⋯ Move to…` menu as alternative; invalid move snaps back with a toast naming missing fields; Lost drop opens reason modal; Won requires linked policy. Mobile: stage tabs with vertical card list.

### 2.5.13 Tasks (Module 11)
```
Tasks       [List | Calendar]                                    [+ New task]
Views: Today · Overdue (3) · Upcoming · All · By client     Priority▾ Category▾ Source▾ (Manual/Automation)
☐ Call M. Santos about fund switch        Today 9:30   High   Follow-up   M. Santos      ⋯
☐ Final outreach: PL-1029384              Today        High   Lapse       🤖 Automation  ⋯
Bulk: [Complete][Reschedule][Priority][Delete]
Calendar: month grid with counts; day click → list. Task drawer: details, links, reminder, recurrence, checklist.
```

### 2.5.14 Email Center (Module 12)
```
Email Center     Tabs: Approvals (3) | Outbox | Sent | Templates | Automation
Approvals:  ☐ 🎂 Birthday · Patricia Reyes → p@…     Subject: Happy Birthday, Patricia!   [Preview] [Edit] [Reject]
 [Approve selected (3)…]  → confirmation: recipients list + sample previews + "I understand these will be sent"
Compose (modal/page): Recipients (chips; bulk from selection, exclusions listed) · Template ▾ · Subject · Body (rich text)
  Merge fields {{first_name}} ▾ · Preview as: [client ▾] · ⚠ Missing: {{amount_due}} for 2 clients · [Send test to me] [Save draft] [Submit for approval]
Templates: list + editor with merge-field palette and live preview.
Automation: rule cards (enabled switch, lead days, template, approval mode "Manual ▸ (recommended)"), [Dry run] [Run now] · Run log table · [Pause all automation]
```
A persistent notice: "Emails are never sent without your approval."

### 2.5.15 Reports & Analytics (Module 13)
```
Reports      Report ▾ Production | Pipeline | Persistency | Client Base | Activity | Lapse
Range: This year ▾  Group: Month ▾  Compare: Previous period ☑                 [Save preset] [Export ▾ CSV/Excel/PDF]
KPI strip: APE ₱2.3M (+12%) · Policies 38 · Target attainment 92%
┌ Chart (bars vs target line) ░░░░░░░ ┐   ┌ Breakdown table (sortable) ┐
Definitions ⓘ "APE = annualized premium of policies issued in the period."     Data as of 06:00 today
```

### 2.5.16 Settings (Module 14)
```
Settings     (left tabs / mobile accordion)
Profile · Security · Preferences · Business Rules · Notifications · Automation · Email · Pipeline & Catalogs ·
Targets · Data Tools (Import / Export / Backups / Archive) · Audit Log · About
Business Rules:  Anticipated lapse after (5) days overdue   Grace period (31) days   Watch window (3)
  Premium reminder (5) days before   Birthday lead (3)   Delivery overdue after (7)   Review interval (12) months …
  Helper text beside each: "Applies from the next scan; past flags unchanged."                [Reset defaults][Save]
Security: change password · 2FA · active sessions list [Sign out others]
About: version, independent-tool disclaimer, data processor list (email provider)
```

### 2.5.17 Import wizard (Settings → Data Tools)
```
Step 1 Upload (.xlsx/.csv ≤10 MB) → Step 2 Map columns (source ▾ → field, saved templates)
→ Step 3 Preview & duplicates (counts: 90 valid · 6 duplicates · 4 errors; table with row status; [Download errors])
   Duplicate handling: ● Skip ○ Update empty fields ○ Overwrite ○ Create new
→ Step 4 Confirm: "No emails or tasks will be created for past events." [Commit import]
→ Result summary + [Roll back (until Dec 09)]
```

### 2.5.18 Key modals
| Modal | Content |
|---|---|
| Quick Add | Tabs Client / Task / Appointment (implemented in prototype) |
| Record payment | Date*, amount*, method, reference; shows effect preview ("clears Anticipated Lapse flag") |
| Log contact | Channel, outcome, note, promised date |
| Mark lapsed | Red header; explanation; reason*; type `LAPSED` to enable button |
| Approve emails | Counts, recipient list with exclusions, 3 sample previews, checkbox "I reviewed…" |
| Move opportunity | Missing-field prompts; Lost reason |
| Confirm logout / archive / discard changes | Standard confirm |

### 2.5.19 System states
Loading skeletons · empty states with CTA · inline error with Retry · 404 · 403 · offline banner · session-expired modal (re-login without losing form state) · maintenance page.

---
## 2.6 Page inventory and routes
`/login`, `/forgot-password`, `/reset-password/:token`, `/dashboard`, `/clients`, `/clients/:id`, `/policies`, `/policies/:id`, `/birthdays`, `/lapses`, `/policy-review`, `/policy-review/:id`, `/policy-delivery`, `/after-sales`, `/new-business`, `/pipeline`, `/tasks`, `/email` (`/email/compose`, `/email/templates/:id`), `/reports`, `/settings/:section`, `/settings/import/:id`, `*` (404).
