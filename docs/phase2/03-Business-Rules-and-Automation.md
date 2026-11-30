# Business Rules and Automation Requirements

Rules are numbered `BR-<AREA>-nn`. Values in **[brackets]** are configurable defaults (Settings). Dates use Asia/Manila.

---
## Part 1: Business Rules

### Hard safety rules (apply system-wide)
| ID | Rule |
|---|---|
| **BR-SAFE-01** | The system **never automatically declares a policy lapsed**, whether from an overdue payment, a passed grace period, or any other signal. "Lapsed" is set only by an explicit advisor action with a typed reason and confirmation. |
| **BR-SAFE-02** | The system **never sends a real email without advisor approval** by default. Auto-send exists only as an explicit per-rule opt-in (BR-EML-02) and is **off** at install. |
| **BR-SAFE-03** | In non-production environments the email provider is replaced by a sink that records but does not deliver. |
| **BR-SAFE-04** | The system does not contact Pru Life UK systems or change official records; policy status is always the advisor's own record. |

### Multiple policies per client (BR-POL)
| ID | Rule |
|---|---|
| BR-POL-01 | A client may own any number of policies. A policy has exactly one owner client at a time. The insured and payor may be other clients or free-text persons. |
| BR-POL-02 | Policy numbers are unique per advisor. Registering a duplicate number is blocked, with a link to the existing policy. |
| BR-POL-03 | Allowed status transitions: Pending → In Force / Declined / Cancelled; In Force → Lapsed / Surrendered / Matured / Cancelled; Lapsed → Reinstated (→ In Force). Other transitions are blocked. Transitions to Lapsed, Surrendered, Cancelled require a reason. |
| BR-POL-04 | Client totals (policy count, annual premium) include only In Force and Reinstated policies. |
| BR-POL-05 | Archiving a client with In Force policies is blocked unless the policies are transferred or the advisor confirms archiving both. |
| BR-POL-06 | The policy anniversary is the month/day of the issue date; the first anniversary falls one year after issue. Anniversaries are tracked only for In Force/Reinstated policies. |
| BR-POL-07 | Beneficiary percentages within a class (primary, contingent) must total exactly 100%. |

### Prospect-to-client conversion (BR-CLI)
| ID | Rule |
|---|---|
| BR-CLI-01 | A person starts as Prospect or Client; Inactive and Archived are separate states. |
| BR-CLI-02 | A Prospect becomes a Client when (a) a policy linked to them reaches In Force, or (b) the advisor converts them manually with confirmation. Conversion sets `client_since`, keeps all history, and closes open prospect-only follow-up tasks after prompting. |
| BR-CLI-03 | Duplicate detection on create: match on normalized mobile, or email, or (full name + birth date). Match → warning with "open existing / merge / create anyway." |
| BR-CLI-04 | A Client with no In Force policy for [24 months] may be suggested as Inactive; the advisor decides. |
| BR-CLI-05 | A client cannot revert to Prospect; "lost" prospects stay Prospect with the sub-status Not Interested. |

### Task creation and completion (BR-TSK)
| ID | Rule |
|---|---|
| BR-TSK-01 | A task requires a title and due date. Tasks created from a record inherit its client link. |
| BR-TSK-02 | Automation-created tasks are labeled with source rule and are idempotent (BR-DUP-01). |
| BR-TSK-03 | Completing a task records `completed_at` and optionally a note on the client's timeline. |
| BR-TSK-04 | Completing a task never changes a related record's status automatically, except where the module explicitly offers a prompt (e.g. completing "Deliver policy" asks whether to mark the delivery Delivered). |
| BR-TSK-05 | When the underlying condition resolves (e.g. premium paid), related open automation tasks are auto-cancelled with the reason "Resolved," not deleted. |
| BR-TSK-06 | Overdue is derived: not completed and due date before today. |
| BR-TSK-07 | Recurring tasks create the next occurrence only when the current one is completed or cancelled. |

### Birthday and anniversary reminders (BR-BDA)
| ID | Rule |
|---|---|
| BR-BDA-01 | Birthdays apply to clients and prospects with a birth date and who are not archived/opted-out. Anniversaries apply to In Force/Reinstated policies. |
| BR-BDA-02 | Reminder lead time is [3 days]: on that day the system creates a task and (if enabled) a draft email, both needing the advisor's action. |
| BR-BDA-03 | A Feb 29 birthday is observed Feb 28 in non-leap years. |
| BR-BDA-04 | One event per (subject, calendar year). A skipped or snoozed event does not recreate that year. |
| BR-BDA-05 | If the client has no valid email or opted out, create a "Call/message client" task instead of a draft. |
| BR-BDA-06 | Policy anniversaries are not generated for the issue year itself. |

### Premium payment monitoring (BR-PRM)
| ID | Rule |
|---|---|
| BR-PRM-01 | Each In Force policy has a schedule of installments derived from mode, premium and issue date. Installment states: Upcoming, Due (due today), Paid, Overdue (due date passed, unpaid), Waived. |
| BR-PRM-02 | Payments are recorded by the advisor (date, amount, reference). The system does not verify payment with the insurer. |
| BR-PRM-03 | An installment is Paid when recorded payments ≥ amount; partial payments show "Partially paid" and stay Overdue until covered. |
| BR-PRM-04 | A due-soon reminder task is created [5 days] before the due date (AUT-04), and not if already paid. |
| BR-PRM-05 | Auto-debit/credit-card policies are flagged "Auto" and use a [2-day] verification reminder after the due date instead of a pre-due reminder. |
| BR-PRM-06 | Overdue installments do **not** change policy status (BR-SAFE-01). They only drive the lapse flag. |

### Anticipated lapse monitoring (BR-LAP)
| ID | Rule |
|---|---|
| BR-LAP-01 | Subject: In Force / Reinstated policies with at least one unpaid installment. |
| BR-LAP-02 | Risk levels: **Watch**: due within [3 days] and unpaid (informational). **Anticipated Lapse**: unpaid [≥ 5 days] past due date (advisor-confirmed threshold). **Critical**: unpaid and within [7 days] of the end of the grace period (grace [31 days], pending confirmation) or beyond it. |
| BR-LAP-03 | Entering Anticipated Lapse creates one follow-up task and one draft reminder (approval required), once per installment (BR-DUP-01). |
| BR-LAP-04 | Escalation: entering Critical creates one additional task "Final outreach," once per installment. |
| BR-LAP-05 | Recording full payment resolves the flag, cancels open lapse tasks and supersedes unsent lapse drafts (status Cancelled: Resolved). |
| BR-LAP-06 | **No automatic lapse.** Past the grace period the flag stays Critical until the advisor chooses: record payment, dismiss with reason, or mark Lapsed (confirmed). |
| BR-LAP-07 | "Promised payment date" suppresses new reminders until that date passes. |
| BR-LAP-08 | A flag dismissed with reason stays dismissed for that installment; a later installment is evaluated independently. |

### Policy review scheduling (BR-REV)
| ID | Rule |
|---|---|
| BR-REV-01 | A review is **due** when a client has an In Force policy and no completed review within [12 months]. The system suggests, and the advisor schedules. |
| BR-REV-02 | Suggestions start [30 days] before the due date, with one suggestion task per client per cycle. |
| BR-REV-03 | Scheduling requires a future date/time. A reminder task is created [1 day] before. |
| BR-REV-04 | A review with a passed date and not completed becomes Missed; the system prompts reschedule or cancel. |
| BR-REV-05 | Completing a review sets the next due date to completed date + interval. |
| BR-REV-06 | Review outcomes may create opportunities or tasks, but only with the advisor's confirmation. |

### Policy delivery tracking (BR-DLV)
| ID | Rule |
|---|---|
| BR-DLV-01 | A delivery record is created when a policy moves to In Force (or is registered already issued) and has no delivery record. Policies registered as historical (issue date > [90 days] ago) are created as "Delivered (historical)" to avoid noise. |
| BR-DLV-02 | A delivery task is created at creation, due [3 days] after the received-by-advisor date. |
| BR-DLV-03 | Not delivered within [7 days] of issue → overdue highlight and one reminder task. |
| BR-DLV-04 | Delivered requires a date between issue date and today. |
| BR-DLV-05 | Completing delivery starts the After Sales sequence if enabled (BR-ASL-01). |

### After sales (BR-ASL)
| ID | Rule |
|---|---|
| BR-ASL-01 | On delivery completion, the default sequence creates touchpoints at day [0, 7, 30, 90] and the first anniversary, each as a task (and optional draft). The sequence is editable. |
| BR-ASL-02 | A service request needs client, type and due date. Policy is required for policy-specific types. |
| BR-ASL-03 | Request statuses follow Open → In Progress → (Waiting on Client / Submitted / Waiting on Company) → Completed or Cancelled. |
| BR-ASL-04 | Closing requires an outcome note. A request open longer than [14 days] without activity is flagged stale. |

### Sales pipeline stage changes (BR-PIP)
| ID | Rule |
|---|---|
| BR-PIP-01 | Stages are ordered. Forward and backward moves are allowed, except into Won (only via BR-PIP-04). |
| BR-PIP-02 | Entering Proposal or later requires expected APE > 0 and a product interest. |
| BR-PIP-03 | Entering Application creates (or links) an application with its requirements checklist. |
| BR-PIP-04 | **Won** requires a linked policy that is In Force; the system offers to register one. Issued/Won automatically converts the prospect to a client (BR-CLI-02). |
| BR-PIP-05 | **Lost** requires a reason; reopening returns the card to its last open stage. |
| BR-PIP-06 | Every stage change is logged (from, to, time, note). Probability defaults from the stage but can be overridden. |
| BR-PIP-07 | Opportunities with no activity for [30 days] are flagged Stale (flag only). |

### Email approval (BR-EML)
| ID | Rule |
|---|---|
| BR-EML-01 | Every email, whether manual, bulk or automated, is created as a Draft. Sending requires a state change to Approved by the advisor. |
| BR-EML-02 | Per-rule **auto-send** may be enabled only through Settings with an explicit confirmation dialog, is off by default, and applies only to that rule. Rules for lapse outreach cannot be auto-sent. |
| BR-EML-03 | Approval is recorded (who, when). Editing an approved draft returns it to Pending Approval. |
| BR-EML-04 | Bulk approval shows a recipient list and a sample preview of at least the first, middle and last messages; the advisor may exclude recipients before confirming. |
| BR-EML-05 | Messages are never created or sent to opted-out clients, archived clients, or addresses marked invalid/bounced, and are skipped with a logged reason. |
| BR-EML-06 | Unresolved merge fields block approval. |
| BR-EML-07 | Sent messages are immutable and cannot be unsent. Failures are retried up to [3] times, then marked Failed. |
| BR-EML-08 | A draft not approved within [14 days] after its trigger date expires (Cancelled: Expired). |
| BR-EML-09 | Send limit per day [100]; excess messages stay Queued for the next day. |

### Duplicate automation prevention (BR-DUP)
| ID | Rule |
|---|---|
| BR-DUP-01 | Every automation outcome has a **subject key** (`<rule>:<subject_id>:<period>`) enforced by a unique constraint; a second run for the same key does nothing. |
| BR-DUP-02 | Re-running a day's scan (manual rerun, retry, restart) must produce no additional tasks, drafts or notifications. |
| BR-DUP-03 | A new manual task/draft for the same subject is allowed but shows a warning if an automated one exists. |
| BR-DUP-04 | Disabling and re-enabling a rule does not backfill past missed dates beyond [7 days]. |
| BR-DUP-05 | Changing a policy's due date generates a new period key for future reminders and cancels unsent reminders for the old date. |

### Excel import and duplicate detection (BR-IMP)
| ID | Rule |
|---|---|
| BR-IMP-01 | Import runs in two steps: **Preview** (parse, map, validate, detect duplicates, no data written) then **Commit** (advisor-approved). |
| BR-IMP-02 | Supported: .xlsx and .csv, ≤ [10 MB] and [5,000 rows] per file. Original file is never modified. |
| BR-IMP-03 | Column mapping is user-confirmed and saved as a reusable template. |
| BR-IMP-04 | Row validation uses the same rules as manual entry. Invalid rows are rejected into an error report (row number, field, reason) and do not block valid rows. |
| BR-IMP-05 | Duplicate detection for clients: exact match on normalized mobile or email, or full name + birth date; probable match on similar name (fuzzy) + same birth year. For policies: exact policy number. |
| BR-IMP-06 | For each duplicate, the advisor chooses per file or per row: **Skip**, **Update empty fields only**, **Overwrite**, **Create new**. Default is Skip. |
| BR-IMP-07 | Imported policies must resolve to a client (by mapped client key, name + birth date, or mobile); unresolved rows go to the error report. |
| BR-IMP-08 | Imported records are tagged with the import batch ID; the **entire batch can be rolled back** within [14 days] if no dependent edits were made (otherwise listed for manual review). |
| BR-IMP-09 | Import does **not** trigger emails, tasks for past events, or delivery/after-sales sequences (silent mode). Reminder generation starts from the import date forward only. |
| BR-IMP-10 | Dates parsed as day/month/year with ambiguous dates flagged in preview. Phone numbers are normalized. Amounts accept ₱, commas. |
| BR-IMP-11 | The import summary reports: rows read, valid, created, updated, skipped, rejected. |

---
## Part 2: Automation Requirements

Common to all automations:
- Executed by the scheduler daily at [6:00 AM Asia/Manila] unless noted. The advisor can disable each rule and run a **dry run**.
- Output is always **tasks, drafts, flags and notifications**, never an outbound email, unless auto-send is explicitly enabled (BR-EML-02), and never a status change to Lapsed.
- Every run is recorded in an **Automation Run Log** (rule, subject key, outcome: created / skipped-duplicate / skipped-opt-out / error).
- Failures retry [3] times with backoff, then notify the advisor.

| ID | Name | Trigger / Schedule | Conditions | Actions | Approval | Duplicate prevention |
|---|---|---|---|---|---|---|
| AUT-01 | Birthday greeting prep | Daily; event date − [3] days | Client/prospect active, birth date present, not opted out | Create task "Send birthday greeting"; if valid email, create draft from Birthday template | Draft needs approval | Key `bday:<client>:<year>` |
| AUT-02 | Policy anniversary prep | Daily; anniversary − [3] days | Policy In Force/Reinstated; not issue year; client not opted out | Create task + draft (Anniversary template) | Draft needs approval | Key `anniv:<policy>:<year>` |
| AUT-03 | Lapse risk scan | Daily | Unpaid installments meeting BR-LAP-02 | Set/update flag level; at Anticipated Lapse create follow-up task + draft reminder; at Critical create final-outreach task | Draft needs approval; **no auto-send allowed** | Keys `lapse-ant:<installment>`, `lapse-crit:<installment>` |
| AUT-04 | Premium due reminder | Daily; due − [5] days | Installment Upcoming, policy In Force, not Auto-pay | Create task "Remind client of premium due"; optional draft | Draft needs approval | Key `prem-due:<installment>` |
| AUT-05 | Auto-pay verification | Daily; due + [2] days | Auto-pay policy, installment not marked Paid | Create task "Verify auto-debit/charge" | n/a | Key `prem-auto:<installment>` |
| AUT-06 | Premium payment resolution | On payment recorded (event) | Installment fully paid | Clear flag; cancel open related tasks and unsent drafts (reason: Resolved) | n/a | Idempotent by installment state |
| AUT-07 | Review suggestions | Weekly (Monday 6:00) | BR-REV-01/02 | Create "Schedule annual review" task | n/a | Key `review-due:<client>:<cycle>` |
| AUT-08 | Delivery & after-sales sequence | On policy In Force / delivery Delivered (event); daily for overdue | BR-DLV, BR-ASL | Create delivery task; overdue reminder; sequence touchpoint tasks with due dates | Drafts need approval | Keys `deliv:<policy>`, `asl:<policy>:<step>` |
| AUT-09 | Morning digest | Daily at [7:00]; optional | Items due today/overdue/pending approvals | Send a digest email **to the advisor only** (system notification email), or in-app notification | Not applicable (self-notification, setting-controlled) | Key `digest:<date>` |
| AUT-10 | Stale item flags | Daily | Opportunities idle > [30] days; requests idle > [14] days; drafts un-approved > [14] days | Flag stale; expire old drafts (BR-EML-08) | n/a | Idempotent flags |
| AUT-11 | Monthly report | 1st of month, optional | Setting enabled | Generate report and notify (or email to self) | Self only | Key `report:<yyyy-mm>` |
| AUT-12 | Backup/export check | Daily | n/a | Verify last backup success; notify on failure | n/a | n/a |

### Scheduling and operational requirements
| ID | Requirement |
|---|---|
| AUT-R1 | All schedule times are evaluated in Asia/Manila regardless of server timezone. |
| AUT-R2 | A missed run (server down) executes on recovery for the current day only; events older than [7 days] are not backfilled (BR-DUP-04). |
| AUT-R3 | A "Run now" and "Dry run" control exists per rule (Dry run writes nothing). |
| AUT-R4 | The run log is viewable and filterable; it shows why each item was skipped. |
| AUT-R5 | A global **pause all automation** switch exists. |
| AUT-R6 | Automation cannot modify clients, policies (other than flags), or pipeline stages. |
