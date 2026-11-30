# 6. Automation Design

All times **Asia/Manila (UTC+8, no DST)**. Server runs UTC; the scheduler converts. Every automation is governed by BR-SAFE-01/02 and BR-DUP-01..05.

## 6.1 Scheduler timeline (default)

| Time (Manila) | Job | Rule |
|---|---|---|
| every minute | `schedule:run`; dispatch due `scheduled` emails; task reminders | AUT-R, task reminders |
| 05:30 | Rebuild `clients.stats`; backup check (AUT-12) | |
| 06:00 | **Daily automation sweep**: `birthday_prep`, `anniversary_prep`, `premium_due`, `auto_pay_verify`, `lapse_scan`, `delivery_sequence`(overdue), `stale_flags`, draft expiry | AUT-01..06, 08, 10 |
| 06:15 Mon | `review_suggest` | AUT-07 |
| 07:00 | `digest` (self-notification) | AUT-09 |
| 02:00 | Purge archived > 30 days; TTL housekeeping | |
| 1st of month 07:30 | `monthly_report` (optional) | AUT-11 |

The sweep runs rules **sequentially in a fixed order** per advisor (lapse after premium) under a Redis lock `automation:{advisor}:{rule}`; scheduler uses `onOneServer()` and `withoutOverlapping()`.

## 6.2 Idempotency mechanism (applies to every rule)

```
for each candidate subject:
    key = "<rule>:<subject_id>:<period>"
    try  insert automation_logs {rule_key, subject_key:key, outcome:"created", …}
         (unique partial index on {rule_key, subject_key} where outcome="created")
    catch DuplicateKey → log outcome "skipped_duplicate"; continue
    create outputs (task / draft / flag / notification) inside the same transaction
    on failure → transaction rolls back the lock row too
```
Re-running the sweep any number of times produces no additional outputs (BR-DUP-02). Dry-run writes `dry_run` logs without `created` outcome, so they never block a real run.

Subject-key periods: `bday:<client>:<year>`, `anniv:<policy>:<year>`, `prem-due:<installment>`, `prem-auto:<installment>`, `lapse-ant:<installment>`, `lapse-crit:<installment>`, `review-due:<client>:<cycle>`, `deliv:<policy>`, `asl:<policy>:<step>`, `digest:<date>`, `report:<yyyy-mm>`. When a policy's due date changes, the installment is re-keyed by its new `due_date` (BR-DUP-05), and unsent drafts for the old date are cancelled.

## 6.3 Common outcome rules
- Outputs are **tasks, drafts (`pending_approval`), flags and notifications only**. Nothing is sent; nothing changes to Lapsed.
- Skip with logged reason when: client archived/inactive-excluded, `email_opt_out`/`do_not_contact`, no valid email (task-only fallback), policy not in force, automation paused, rule disabled.
- Failures: job retries 3× (1m/5m/15m); then `error` log + in-app notification.

## 6.4 Workflow diagrams

### 6.4.1 Birthday reminders (AUT-01)
```mermaid
flowchart TD
  A[06:00 sweep · birthday_prep] --> B[Find clients with birth_md = today + lead_days<br/>observed date: Feb29→Feb28 if non-leap]
  B --> C{active, not archived,<br/>birth_date present?}
  C -- no --> S1[skip · log]
  C -- yes --> D{greetings row exists<br/>for client+year?}
  D -- yes --> S2[skip_duplicate]
  D -- no --> E[insert automation_log lock<br/>+ create greetings row status=upcoming]
  E --> F[create task: Send birthday greeting<br/>due = event date]
  F --> G{email_opt_out or<br/>no valid email?}
  G -- yes --> H[task title: Call/message client<br/>greeting stays upcoming]
  G -- no --> I[render template → email_logs<br/>status=pending_approval]
  I --> J[notification: 1 greeting awaiting approval]
  J --> K{Advisor approves?}
  K -- approve --> L[queued → send → sent<br/>greeting=sent · task completed]
  K -- skip --> M[greeting=skipped · task cancelled]
  K -- no action 14 d --> N[draft expired · cancelled]
```

### 6.4.2 Policy anniversary reminders (AUT-02)
Same as 6.4.1 with these differences: candidates are `policies` with `status in (in_force, reinstated)` and `anniversary_md = today + lead_days`, excluding the issue year (BR-BDA-06); `greetings.kind = anniversary`, key `anniv:<policy>:<year>`; template merge fields include `{{product_name}}`, `{{years_in_force}}`; if a client has several anniversaries within the same 7 days, drafts are generated per policy but the notification groups them ("3 anniversaries for Maria Santos").

### 6.4.3 Premium due reminders (AUT-04/05/06)
```mermaid
flowchart TD
  A[06:00 · premium_due] --> B[installments status=upcoming<br/>due_date = today + premium_reminder_days]
  B --> C{policy in force<br/>and not auto-pay?}
  C -- no --> AP[auto-pay path: due_date + 2 d unpaid → task 'Verify auto-debit']
  C -- yes --> D{key prem-due:installment exists?}
  D -- yes --> X[skip_duplicate]
  D -- no --> E[lock + create task 'Remind client of premium due']
  E --> F{valid email, not opted out,<br/>draft setting on?}
  F -- yes --> G[draft premium_reminder → pending_approval]
  F -- no --> H[task only]
  P[Event: payment recorded] --> Q[installment paid]
  Q --> R[cancel open tasks cancel_reason=resolved<br/>cancel unsent drafts reason=resolved<br/>clear lapse flag · log activity]
```

### 6.4.4 Anticipated lapse monitoring (AUT-03) — flag only, never lapse
```mermaid
flowchart TD
  A[06:00 · lapse_scan] --> B[installments status=upcoming and due_date < today<br/>on in_force or reinstated policies]
  B --> C[days_overdue = today − due_date<br/>grace_end = due_date + grace_days]
  C --> D{level}
  D -- "due within 3 d, unpaid" --> W[Watch · informational · no task]
  D -- "days_overdue ≥ 5" --> AN[Anticipated Lapse]
  D -- "within 7 d of grace_end or beyond" --> CR[Critical]
  AN --> E{lapse-ant key exists?}
  E -- no --> F[lock · set lapse.level/status=active<br/>task 'Follow up overdue premium' High<br/>draft lapse reminder pending_approval]
  CR --> G{lapse-crit key exists?}
  G -- no --> H[lock · task 'Final outreach' High · notification]
  F --> Z[(policy.status unchanged)]
  H --> Z
  Z --> M[Only advisor action POST /policies/id/status to=lapsed<br/>with reason + confirm_text can set Lapsed]
  PR{lapse.status = promised<br/>and promised_date ≥ today?} -. suppress new reminders .-> E
```
Re-evaluation each day updates `lapse.level` upward only while unpaid; payment → `resolved`. Beyond grace the flag remains **Critical** — never automatic lapse (BR-LAP-06). Auto-send is not available for this rule.

### 6.4.5 Policy review reminders (AUT-07)
```mermaid
flowchart TD
  A[Mon 06:15 · review_suggest] --> B[clients with ≥1 in-force policy<br/>and next_review_due ≤ today + 30 d]
  B --> C{no scheduled/suggested review<br/>in current cycle?}
  C -- no --> X[skip]
  C -- yes --> D{key review-due:client:cycle?}
  D -- exists --> X
  D -- new --> E[create policy_reviews status=suggested<br/>task 'Schedule annual review']
  F[Advisor schedules review] --> G[status=scheduled · create reminder task at −1 day<br/>optional invitation draft pending_approval]
  H[Daily: scheduled_date < today and not completed] --> I[status=missed · prompt reschedule]
  J[Review completed] --> K[next_review_due = completed + interval<br/>clear suggestion task]
```

### 6.4.6 Task reminders
```mermaid
flowchart LR
  A[Task saved with due_date/time + reminder offset] --> B[compute remind_at UTC from Manila time]
  B --> C[(index remind_at, reminded_at)]
  D[Every minute] --> E[find tasks: remind_at ≤ now, reminded_at null, status open]
  E --> F[atomic update reminded_at=now WHERE reminded_at IS NULL]
  F -- matched --> G[create notification dedupe_key=task-reminder:id]
  F -- not matched --> X[another worker handled it]
  H[Task rescheduled] --> I[reset reminded_at and recompute remind_at]
  J[Task completed/cancelled] --> K[no reminder]
  L[06:00 daily] --> M[notification: N overdue tasks · dedupe overdue:yyyy-mm-dd]
```

### 6.4.7 Email preparation and approval (state machine)
```mermaid
stateDiagram-v2
  [*] --> draft: manual compose (unsaved)
  draft --> pending_approval: save / automation creates
  pending_approval --> pending_approval: edit (re-render)
  pending_approval --> approved: advisor Approve (merge fields resolved)
  pending_approval --> rejected: advisor Reject
  pending_approval --> cancelled: expired 14 d / resolved / opted-out
  approved --> scheduled: scheduled_at in future
  approved --> queued: send now
  scheduled --> queued: scheduled time reached
  scheduled --> pending_approval: edit after approval
  queued --> sent: provider accepted
  queued --> queued: retry ≤3 (backoff)
  queued --> failed: retries exhausted
  sent --> delivered: provider webhook (optional)
  sent --> bounced: bounce webhook → client email.status=bounced
  failed --> queued: advisor Retry
  sent --> [*]
```
**Send guard (`SendApprovedEmail` job):** before sending, re-check: status ∈ {queued}, `approval.at` present, client not opted out/archived, address not bounced, daily limit not exceeded (else remains queued for the next day), environment sink rules (non-prod never delivers). **Auto-send** is a per-rule setting enabled only through `PATCH /automation/rules/{key}` with typed confirmation; ineligible for `lapse_scan`; default `manual`.

**Bulk path:** select clients → `/email/drafts/bulk` creates one `pending_approval` message per eligible client (opt-outs and invalid emails excluded with reasons) → advisor reviews sample + recipient list → `/approve-bulk` with `confirm_count` → messages queued individually, throttled to the daily limit.

## 6.5 Operations and observability
- `automation_logs` + Settings → Automation → Run log with filters by rule/outcome; shows skip reasons.
- Global **Pause** and per-rule enable; banner when paused; **Dry run** and **Run now** per rule.
- Missed sweep (server down): next sweep processes today's window plus up to 7 days back (BR-DUP-04); older events are not backfilled.
- Alerts: failed jobs, 0 runs in 24 h, email failure rate > 20% → in-app notification (+ optional Sentry).
- Test strategy: unit tests per rule with frozen Manila time (including Feb 29, year boundary, midnight UTC vs Manila), idempotency tests (run twice), and sink-email tests.
