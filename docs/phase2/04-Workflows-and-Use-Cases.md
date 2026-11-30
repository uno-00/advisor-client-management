# Workflows and Use Cases

Notation: **A** = Advisor action, **S** = System behavior. Alternate and exception flows are marked **Alt** / **Exc**.

---
## Part 1: User Workflows

### A. Adding a new client
1. A: Quick Add → Client, or Clients → Add Client.
2. A: Enter name, contact (mobile or email), birth date, status (Prospect/Client), source.
3. S: Validates fields inline (FR-CLI input rules) and normalizes phone/email.
4. S: Runs duplicate check (BR-CLI-03).
   - **Alt:** match found → A chooses *Open existing*, *Merge later*, or *Create anyway*.
5. A: Saves.
6. S: Creates the record, next-birthday event, and timeline entry; shows a success message and the profile.
7. A (optional): Add a policy, an opportunity, or a task from the profile.
- **Exc:** Server error → form values retained, error shown, nothing partially saved.

### B. Registering a policy
1. A: Client profile → Add Policy (or Policies → Register).
2. A: Select owner client; enter policy number, product/type, issue date, premium, mode, status, riders, beneficiaries.
3. S: Validates (BR-POL-02 uniqueness, BR-POL-07 percentages, date rules).
4. S: Generates the premium schedule and next due date; computes anniversary.
5. A: Saves.
6. S: If status is Pending/new In Force → creates delivery record (BR-DLV-01); if In Force and prospect owner → prompts conversion (BR-CLI-02); links/creates opportunity if from pipeline.
7. S: Writes audit and timeline entries.
- **Alt:** Historical policy (issue date > 90 days ago) → delivery created as "Delivered (historical)" without tasks.

### C. Importing existing Excel client records
1. A: Settings → Data Tools → Import.
2. A: Choose entity (Clients or Policies) and upload .xlsx/.csv.
3. S: Reads headers, suggests column mapping (or applies a saved template).
4. A: Confirms/edits mapping; selects duplicate handling (default Skip).
5. S: **Preview**: validates every row, detects duplicates, and shows counts and the first errors. Nothing is saved.
6. A: Reviews, optionally downloads the error report, fixes the source file and re-uploads, or accepts and continues.
7. A: Clicks **Commit import**.
8. S: Writes valid rows tagged with the batch ID, in silent mode (BR-IMP-09). Shows summary: read / created / updated / skipped / rejected.
9. S: Schedules reminders from today forward only.
10. A: May **Roll back batch** within 14 days.
- **Exc:** File too large / wrong type / unreadable → rejected with a clear message and no changes.
- **Recommended order:** import Clients first, then Policies (policies resolve to clients).

### D. Preparing birthday greetings
1. S: Daily scan (AUT-01) creates a task and draft [3] days before each birthday.
2. A: Opens Birthdays & Anniversaries (or the notification/task).
3. A: Selects the item; reviews the draft preview with merged fields.
4. A: Edits the text if desired, then **Approves** (optionally schedules the send for the birthday morning).
5. S: Queues it; sends at the scheduled time; logs the result; marks the event "Sent" and completes the task.
- **Alt:** No email/opt-out → S created a "Call client" task; A calls and clicks **Mark as greeted**.
- **Alt:** A clicks **Skip this year** → no further prompts for that year.

### E. Preparing policy anniversary greetings
Same as D, with the following differences: the event is driven by an In Force policy anniversary (AUT-02), the template includes policy-level merge fields (product, years in force), and a client with multiple policies anniversarying the same week gets **one** combined draft suggestion, with the advisor able to split.

### F. Monitoring anticipated lapses
1. S: Daily scan (AUT-03) evaluates unpaid installments.
2. A: Opens Anticipated Lapses; reviews summary (counts and ₱ at risk by level).
3. A: Opens a flagged policy: sees installment, days overdue, grace remaining, contact history.
4. A: Contacts the client (phone/email); logs the attempt and outcome.
5. A: Chooses one:
   - **Payment received** → records payment → S clears flag and cancels open tasks/drafts (BR-LAP-05).
   - **Promise to pay** → enters promised date → S pauses reminders until then (BR-LAP-07).
   - **Send reminder** → approves the draft (never auto-sent).
   - **Dismiss** → enters reason.
   - **Mark Lapsed** → confirmation dialog with reason (the only way a policy becomes Lapsed).
6. S: Records everything on the policy and client timelines.

### G. Scheduling policy reviews
1. S: Weekly job suggests clients due for review (AUT-07).
2. A: Policy Review → Suggested → selects client → **Schedule**.
3. A: Chooses date/time, mode, agenda, policies in scope.
4. S: Validates future date; creates reminder task; optionally drafts an invitation email (approval needed).
5. A: Conducts the review; opens it → fills checklist, notes, recommendations.
6. A: **Complete review** → S records outcome, sets the next review date, and offers to create opportunities/tasks from recommendations.
- **Alt:** Date passes unrecorded → status Missed → A reschedules or cancels.

### H. Recording policy delivery
1. S: On policy issuance, a delivery record and task exist.
2. A: Delivery → opens the record; sets scheduled date/method.
3. A: Delivers the contract; ticks checklist; enters delivered date, recipient, notes.
4. A: Clicks **Mark Delivered**.
5. S: Validates the date; calculates free-look end date (if configured); offers a thank-you draft; starts the After Sales sequence (BR-ASL-01).
- **Alt:** Attempt failed → log reason, reschedule; status Delivery Failed until the next attempt.

### I. Managing After Sales requests
1. A: After Sales → New Request (or from a policy).
2. A: Selects client, policy, type; enters description, priority, due date; builds requirements checklist.
3. S: Creates the request (Open) and a due-date task.
4. A: Progresses status as work proceeds (Waiting on Client / Submitted / Waiting on Company), adding notes and reference numbers.
5. A (optional): Sends the client a status update via a drafted email.
6. A: **Complete** with outcome note.
7. S: Cancels the task, updates the timeline, updates the KPI.
- Scheduled care touchpoints appear in the same list; A completes them via the task or the item.

### J. Managing new business prospects
1. A: New Business → Add Prospect (or Quick Add).
2. A: Enters contact details, source, interest, estimated premium, next follow-up date.
3. S: Creates the prospect (Client record, status Prospect) and an opportunity at Lead.
4. A: Contacts the prospect; logs notes; updates status (Contacted → Qualified).
5. A: When ready, **Start Application**: product, premium, mode; checklist of requirements.
6. A: Marks requirements received; S creates tasks for missing ones.
7. A: **Submit** → status Submitted; follows up on Under Review / Additional Requirements.
8. S/A: On Approved → Issued, the advisor registers the policy (prefilled); S converts prospect to client and completes the opportunity as Won.
- **Alt:** Not interested → status with reason; follow-ups closed; reopen later.

### K. Moving opportunities through the pipeline
1. A: Pipeline → board view.
2. A: Drags a card to the next stage (or uses the Move menu).
3. S: Validates stage rules (BR-PIP-02/03/04). 
   - **Exc:** Missing APE/product → prompt to complete fields; move not applied until valid.
4. S: Records stage history, updates totals and forecast, and sets default probability.
5. A: Adds next action/date; S creates a task.
6. A: Won → registers/link the issued policy; Lost → picks a reason.

### L. Creating and completing tasks
1. A: Quick Add → Task (or from any record, or Tasks → New).
2. A: Enters title, due date/time, priority, category, client/related link, reminder, recurrence.
3. S: Validates and saves; shows in Today/Upcoming.
4. S: At the reminder time, shows an in-app notification.
5. A: Completes the task (checkbox), optionally adding a note.
6. S: Records completion time; creates next occurrence if recurring; prompts any related status action (BR-TSK-04); logs to timeline.
- **Alt:** Reschedule or snooze instead; or bulk-complete multiple tasks.

### M. Preparing emails for multiple selected clients
1. A: In Clients (or Birthdays, Lapses, etc.) selects multiple rows → **Prepare email**.
2. S: Shows the count; flags and excludes opt-outs, archived clients, and invalid emails with reasons.
3. A: Chooses a template (or writes a message); the system shows merge-field coverage and missing data per recipient.
4. A: Previews as individual messages; excludes any recipient.
5. A: Chooses **Save drafts**, or **Approve and send / schedule**.
6. S: For bulk approval, shows a confirmation with count and sample messages (BR-EML-04); on confirmation, queues each as an individual email respecting the daily limit.
7. S: Logs each message status; shows a result summary (sent, failed, skipped).
8. A: Reviews failures, fixes addresses, retries.

### N. Generating reports
1. A: Reports & Analytics → selects report (Production, Pipeline, Persistency, Client Base, Activity, Lapse).
2. A: Sets date range, grouping, filters, comparison period.
3. S: Computes from source data; displays charts, tables, and definitions; shows "data as of."
4. A (optional): Edits targets in Settings and returns.
5. A: Exports CSV/Excel or prints/saves PDF (includes the independent-tool disclaimer).
6. A (optional): Saves the settings as a preset.

---
## Part 2: Use Case Descriptions

| ID | Use case | Actor | Preconditions | Main flow (summary) | Postconditions | Alternates / Exceptions |
|---|---|---|---|---|---|---|
| UC-01 | Sign in | Advisor | Account exists | Enter email + password (+ 2FA code) → session created | Authenticated; audit entry | Wrong credentials: generic error, rate-limited after 5 attempts; locked 15 min |
| UC-02 | Add client | Advisor | Signed in | Workflow A | Client record exists | Duplicate warning; validation errors |
| UC-03 | Convert prospect | Advisor / System | Prospect exists | Policy reaches In Force (or manual convert) → status Client, `client_since` set | Client, history preserved | Advisor declines auto-prompt → remains Prospect |
| UC-04 | Register policy | Advisor | Owner client exists | Workflow B | Policy, schedule, delivery record | Duplicate number blocked |
| UC-05 | Record premium payment | Advisor | Installment exists | Enter date, amount, reference → installment Paid | Flag cleared; tasks/drafts resolved | Partial payment; overpayment applied to next installment with confirmation |
| UC-06 | Change policy status | Advisor | Policy exists | Choose new status → reason (if required) → confirm | Status history entry | Invalid transition blocked |
| UC-07 | Import Excel | Advisor | File available | Workflow C | Records created, batch recorded | Errors rejected into a report; rollback available |
| UC-08 | Prepare greeting | Advisor/System | Event in window | Workflows D/E | Draft approved/sent or marked greeted | No email → call task |
| UC-09 | Review anticipated lapse | Advisor | Flag exists | Workflow F | Resolved, dismissed, or Lapsed (confirmed) | No auto lapse (BR-LAP-06) |
| UC-10 | Schedule/complete review | Advisor | Client with policy | Workflow G | Review completed; next date set | Missed → reschedule |
| UC-11 | Record delivery | Advisor | Delivery record | Workflow H | Delivered; sequence started | Failed attempt logged |
| UC-12 | Manage service request | Advisor | Client/policy | Workflow I | Request completed with outcome | Waiting states; stale flag |
| UC-13 | Manage prospect/application | Advisor | Prospect | Workflow J | Application issued or prospect lost | Additional requirements loop |
| UC-14 | Move opportunity | Advisor | Opportunity exists | Workflow K | Stage updated + history | Validation blocks move |
| UC-15 | Manage task | Advisor/System | None | Workflow L | Task completed/cancelled | Recurrence; bulk actions |
| UC-16 | Approve and send email | Advisor | Draft exists | Review → Approve → queue → send → log | Sent message logged | Opt-out skipped; bounce; retry then Failed |
| UC-17 | Bulk email | Advisor | Multiple clients selected | Workflow M | Individual messages queued | Exclusions; daily limit |
| UC-18 | Run automation | Scheduler | Rule enabled | Scan → create outputs → run log | Tasks/drafts/flags created once | Duplicate skipped; failure retried |
| UC-19 | Generate report | Advisor | Data exists | Workflow N | Report displayed/exported | Empty range shows an empty state |
| UC-20 | Configure settings | Advisor | Signed in | Edit and save (thresholds, rules, templates) | Applied to next run; audited | Out-of-range values rejected |
| UC-21 | Archive/restore record | Advisor | Record exists | Archive (confirm) / restore | Hidden from lists and automation; restorable 30 days | Blocked with In Force policies (BR-POL-05) |
| UC-22 | Export data | Advisor | Signed in | Choose entities → generate file | File downloaded; audit entry | Large exports run in the background |
| UC-23 | Global search | Advisor | Signed in | Type query → grouped results → open | Navigation | No results state |
| UC-24 | Pause automation | Advisor | Signed in | Toggle global pause | No runs until resumed | Banner shown while paused |

### Sample detailed use case: UC-09 Review anticipated lapse
- **Primary actor:** Advisor. **Secondary:** Scheduler (creates flags).
- **Preconditions:** A policy is In Force/Reinstated with an unpaid installment that is ≥ 5 days past its due date.
- **Trigger:** Advisor opens Anticipated Lapses, or a notification/task.
- **Main success scenario:** (1) System lists flagged policies sorted by risk. (2) Advisor opens one. (3) System shows installment, ₱ due, days overdue, grace remaining, contact log. (4) Advisor logs a call with outcome "Will pay Friday" and a promised date. (5) System sets status Promised and pauses reminders. (6) On the promised date, advisor records the payment. (7) System clears the flag, cancels open tasks, and writes timeline entries.
- **Extensions:** 4a. Advisor sends a reminder: draft is created, advisor approves, system queues the email. 6a. Promise date passes without payment: system resumes reminders and shows "Promise broken." 7a. Advisor decides the policy has officially lapsed: marks Lapsed with typed confirmation and reason.
- **Postconditions:** Policy status changes only by advisor action; full history preserved.
- **Business rules:** BR-SAFE-01, BR-LAP-01..08, BR-EML-01.
