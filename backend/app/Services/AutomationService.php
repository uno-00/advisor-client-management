<?php

namespace App\Services;

use App\Models\AdvisorSetting;
use App\Models\AutomationLog;
use App\Models\Client;
use App\Models\EmailMessage;
use App\Models\Installment;
use App\Models\Policy;
use App\Models\PolicyReview;
use App\Models\Task;
use App\Models\User;
use App\Support\Manila;
use App\Support\Premiums;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Throwable;

/**
 * The daily automation (docs/phase3/06-Automation-Design.md), driven by Settings → Automation:
 *  - birthdays / anniversaries: a greeting draft from the first reminder day (no email → a task to call instead);
 *  - premium reminders: a reminder draft at each reminder day before the due date while unpaid; auto-debit
 *    policies get no reminder but a "check the auto-debit" task two days after the due date;
 *  - overdue at the lapse threshold: a High follow-up task and a past-due reminder draft — the policy is never
 *    changed (BR-SAFE-01);
 *  - policy reviews: a task from the first reminder day;
 *  - paid installments: their unsent reminder drafts are cancelled;
 *  - approved emails scheduled for today or earlier are sent (the advisor approved and scheduled them).
 * It only prepares drafts (pending approval), tasks and the scheduled sends: nothing is sent without approval
 * (BR-SAFE-02). Every output is recorded in automation_logs under a unique key, so running it again — every hour,
 * or after the computer was off — never repeats anything (BR-DUP-02).
 */
class AutomationService
{
    private array $counts = ['drafts' => 0, 'tasks' => 0, 'sent' => 0, 'cancelled' => 0, 'skipped' => 0];

    private array $notes = [];

    public function __construct(private readonly User $user) {}

    public static function lastRunKey(int $userId): string
    {
        return "automation:last-run:{$userId}";
    }

    /** @return array{ranAt: string, paused: bool, drafts: int, tasks: int, sent: int, cancelled: int, skipped: int, notes: array<int, string>} */
    public function run(): array
    {
        $settings = $this->user->settingsOrDefault();
        $paused = (bool) $settings->automation_paused;
        if (! $paused) {
            $rules = array_replace(AdvisorSetting::DEFAULT_REMINDER_RULES, array_filter((array) ($settings->reminder_rules ?? []), 'is_array'));
            $data = new AdvisorData($this->user);
            $this->safely('resolved', fn () => $this->cancelResolvedReminders());
            $this->safely('greetings', fn () => $this->greetings($data, $rules));
            $this->safely('premiums', fn () => $this->premiums($data, $rules['premiumReminders'], (int) $settings->lapse_threshold_days));
            $this->safely('reviews', fn () => $this->reviews($rules['policyReviews']));
            $this->safely('scheduled', fn () => $this->sendScheduled());
        }
        $summary = ['ranAt' => now()->toIso8601String(), 'paused' => $paused] + $this->counts + ['notes' => array_slice($this->notes, 0, 20)];
        Cache::forever(self::lastRunKey($this->user->id), $summary);

        return $summary;
    }

    /** One failing rule (e.g. bad data) must not stop the others; the error goes to the log. */
    private function safely(string $what, callable $fn): void
    {
        try {
            $fn();
        } catch (Throwable $e) {
            report($e);
            $this->notes[] = "The {$what} step failed: ".$e->getMessage();
        }
    }

    /** Claims a key; false when it was already done (unique index) — the idempotency lock of the design. */
    private function claim(string $rule, string $key, string $outcome, ?string $detail = null): bool
    {
        if (AutomationLog::ownedBy($this->user)->where('subject_key', $key)->exists()) {
            return false;
        }
        try {
            $log = new AutomationLog(['rule' => $rule, 'subject_key' => mb_substr($key, 0, 120), 'outcome' => $outcome, 'detail' => $detail ? mb_substr($detail, 0, 255) : null]);
            $log->user_id = $this->user->id;
            $log->save();

            return true;
        } catch (QueryException) {
            return false; // another run claimed it at the same moment
        }
    }

    /** The current reminder stage: the smallest reminder day that has been reached (null = not yet / disabled). */
    private static function stage(array $rule, int $daysUntil): ?int
    {
        if (empty($rule['enabled']) || $daysUntil < 0) {
            return null;
        }
        $reached = array_filter((array) $rule['days'], fn ($d) => $daysUntil <= $d);

        return $reached ? min($reached) : null;
    }

    private function task(?Client $c, string $title, string $due, string $priority, string $category): void
    {
        $t = new Task(['client_id' => $c?->id, 'title' => mb_substr($title, 0, 160), 'due_date' => $due, 'priority' => $priority, 'status' => 'Pending', 'category' => $category]);
        $t->user_id = $this->user->id;
        $t->save();
        $this->counts['tasks']++;
    }

    private function markAutomated(EmailMessage $d): void
    {
        if ($d->wasRecentlyCreated && $d->source !== 'automation') {
            $d->update(['source' => 'automation']);
        }
    }

    // ------------------------------------------------------------------ greetings

    private function greetings(AdvisorData $data, array $rules): void
    {
        $celebrations = new CelebrationService($this->user, new EmailService($this->user, app(AuditLogger::class)));
        foreach ($celebrations->list(['withinDays' => 60]) as $row) {
            $rule = $row['kind'] === 'birthday' ? $rules['birthdays'] : $rules['anniversaries'];
            if (self::stage($rule, (int) $row['daysUntil']) === null) {
                continue;
            }
            $key = $row['key']; // birthday:<client>:<date> | anniversary:<policy>:<date>
            $label = $row['kind'] === 'birthday' ? 'birthday' : 'policy anniversary';
            if (! $row['email']) {
                if ($this->claim($row['kind'], $key, 'task', 'no email')) {
                    $client = $data->clients->get((int) $row['clientId']);
                    $this->task($client, "Greet {$row['clientName']} — {$label} on ".EmailService::formatDate($row['date']).' (no email: call or message)', $row['date'], 'Medium', 'Follow-up');
                }

                continue;
            }
            if (! $this->claim($row['kind'], $key, 'draft')) {
                $this->counts['skipped']++;

                continue;
            }
            $d = $celebrations->prepareGreeting($key);
            $this->markAutomated($d);
            $this->counts['drafts']++;
        }
    }

    // ------------------------------------------------------------------ premiums and lapses

    private function premiums(AdvisorData $data, array $rule, int $lapseThreshold): void
    {
        $email = new EmailService($this->user, app(AuditLogger::class));
        $today = Manila::today();
        $overdue = [];
        foreach ($data->installments as $inst) {
            /** @var Installment $inst */
            $policy = $data->policies->get($inst->policy_id);
            $client = $policy ? $data->clients->get($policy->client_id) : null;
            if (! $policy || ! $policy->isActive() || ! $client || $client->archived_at || $inst->waived || Premiums::balance($inst) <= 0) {
                continue;
            }
            $due = Premiums::dueDate($inst);
            $daysUntil = Manila::daysFromToday($due); // negative once past due
            $who = ClientService::fullName($client);
            $what = "{$policy->policy_number} (".PaymentService::peso(Premiums::balance($inst)).' due '.EmailService::formatDate($due).')';

            if ($policy->payment_method === 'auto_debit') {
                // Paid by auto-debit: no reminder to the client; check it went through two days after the due date.
                if ($daysUntil <= -2 && $this->claim('auto_debit', "prem-auto:{$inst->id}", 'task')) {
                    $this->task($client, "Check the auto-debit for {$who} — {$what}", $today, 'Medium', 'Follow-up');
                }

                continue;
            }

            // Before the due date: one reminder per reached reminder day (e.g. 30, 15, 7, on the day).
            $stage = self::stage($rule, $daysUntil);
            if ($stage !== null) {
                $this->premiumReminder($email, $client, $inst, "prem-due:{$inst->id}:{$stage}", "Premium reminder ({$stage} days before)", $who, $what);
            }

            if (Premiums::isOverdue($inst, $today) && Premiums::daysOverdue($inst, $today) >= $lapseThreshold) {
                $overdue[$policy->id][] = $inst;
            }
        }

        // Overdue at the lapse threshold: ONE High follow-up task per policy (all its overdue premiums together),
        // plus a past-due reminder draft for the oldest when the client has an email. Keyed by the oldest overdue
        // premium, so it comes back only if a new, later premium becomes the oldest unpaid one. The policy itself
        // never changes (BR-SAFE-01).
        foreach ($overdue as $policyId => $list) {
            usort($list, fn ($a, $b) => strcmp(Premiums::dueDate($a), Premiums::dueDate($b)));
            $oldest = $list[0];
            $policy = $data->policies->get($policyId);
            $client = $data->clients->get($policy->client_id);
            if (! $this->claim('lapse', "lapse:{$policyId}:{$oldest->id}", 'task')) {
                continue;
            }
            $who = ClientService::fullName($client);
            $total = PaymentService::peso(array_sum(array_map(fn ($i) => Premiums::balance($i), $list)));
            $n = count($list);
            $this->task($client, "Follow up overdue premium — {$who}, {$policy->policy_number}: {$n} unpaid ".($n === 1 ? 'premium' : 'premiums')." ({$total}), oldest due ".EmailService::formatDate(Premiums::dueDate($oldest)).($client->email ? '' : ' — no email: call or message'), $today, 'High', 'Follow-up');
            if ($client->email) {
                $this->premiumReminder($email, $client, $oldest, "prem-late:{$oldest->id}", 'Past-due reminder', $who, $policy->policy_number);
            }
        }
    }

    private function premiumReminder(EmailService $email, Client $client, Installment $inst, string $key, string $label, string $who, string $what): void
    {
        if (! $client->email) {
            if ($this->claim('premium_due', $key, 'task', 'no email')) {
                $this->task($client, "{$label}: remind {$who} by phone or message — {$what}", Manila::today(), 'Medium', 'Follow-up');
            }

            return;
        }
        // Never stack: while a reminder for this premium waits for approval, it stands for this stage too.
        $waiting = EmailMessage::ownedBy($this->user)->where('related_installment_id', $inst->id)->where('status', 'pending_approval')->exists();
        if (! $this->claim('premium_due', $key, $waiting ? 'skipped' : 'draft', $waiting ? 'a reminder is already waiting for approval' : null)) {
            return;
        }
        if ($waiting) {
            $this->counts['skipped']++;

            return;
        }
        $d = $email->prepareReminderDraft((string) $inst->id);
        $this->markAutomated($d);
        $this->counts['drafts']++;
    }

    /** A premium that got paid needs no reminder: unsent automatic reminder drafts are cancelled. */
    private function cancelResolvedReminders(): void
    {
        $drafts = EmailMessage::ownedBy($this->user)->whereNotNull('related_installment_id')->where('kind', 'premium_reminder')
            ->whereIn('status', ['pending_approval'])->get();
        foreach ($drafts as $d) {
            $inst = Installment::query()->with('payments')->find($d->related_installment_id);
            if (! $inst || $inst->waived || Premiums::balance($inst) <= 0) {
                $d->update(['status' => 'cancelled', 'rejected_reason' => 'Premium paid — reminder no longer needed']);
                $this->claim('resolved', "resolved:{$d->id}", 'cancelled');
                $this->counts['cancelled']++;
            }
        }
    }

    // ------------------------------------------------------------------ policy reviews

    private function reviews(array $rule): void
    {
        $reviews = PolicyReview::query()->whereIn('status', ['to_schedule', 'scheduled'])
            ->whereHas('policy', fn ($q) => $q->where('user_id', $this->user->id))->with('policy.client')->get();
        foreach ($reviews as $r) {
            $date = ($r->status === 'scheduled' && $r->scheduled_date ? $r->scheduled_date : $r->due_date)->toDateString();
            $stage = self::stage($rule, Manila::daysFromToday($date));
            $c = $r->policy?->client;
            if ($stage === null || ! $c || $c->archived_at) {
                continue;
            }
            if ($this->claim('review', "review:{$r->id}:{$date}", 'task')) {
                $title = $r->status === 'scheduled'
                    ? 'Policy review with '.ClientService::fullName($c)." ({$r->policy->policy_number})"
                    : 'Schedule the policy review of '.ClientService::fullName($c)." ({$r->policy->policy_number}) — due ".EmailService::formatDate($date);
                $this->task($c, $title, $date, 'Medium', 'Policy Review');
            }
        }
    }

    // ------------------------------------------------------------------ scheduled emails

    /** Emails the advisor approved and scheduled are sent on their date (they were approved: BR-SAFE-02 holds). */
    private function sendScheduled(): void
    {
        $r = $this->sendDueEmails();
        $this->counts['sent'] += $r['sent'];
        array_push($this->notes, ...$r['notes']);
    }

    /**
     * Sends the approved emails whose send-at date and time has come (runs every minute, and in every automation run).
     * A per-email lock and a fresh status check make sure an email is never sent twice, even when two runs overlap.
     * A failed send leaves the email approved; it is tried again on the next run.
     *
     * @return array{sent: int, notes: array<int, string>}
     */
    public function sendDueEmails(): array
    {
        $out = ['sent' => 0, 'notes' => []];
        if ($this->user->settingsOrDefault()->automation_paused) {
            return $out;
        }
        $due = EmailMessage::ownedBy($this->user)->where('status', 'approved')->whereNotNull('scheduled_for')
            ->where('scheduled_for', '<=', now())->orderBy('scheduled_for')->pluck('id');
        $email = new EmailService($this->user, app(AuditLogger::class));
        foreach ($due as $id) {
            $lock = Cache::lock("email-send:{$id}", 300);
            if (! $lock->get()) {
                continue; // another run is sending it right now
            }
            try {
                $d = EmailMessage::query()->with('client')->find($id);
                if (! $d || $d->status !== 'approved') {
                    continue;
                }
                $email->send($d);
                $this->claim('scheduled_send', "sent:{$d->id}", 'sent');
                $out['sent']++;
            } catch (Throwable $e) {
                $out['notes'][] = 'Could not send “'.($d->subject ?? 'an email').'”: '.$e->getMessage();
            } finally {
                $lock->release();
            }
        }

        return $out;
    }

    /** Last run summary for Settings → Automation (null before the first run). */
    public static function lastRun(User $user): ?array
    {
        return Cache::get(self::lastRunKey($user->id));
    }

    /** Runs the automation for every active advisor (the scheduled command). */
    public static function runForAll(): array
    {
        $out = [];
        foreach (User::query()->where('is_active', true)->get() as $u) {
            $out[$u->email] = (new self($u))->run();
        }

        return $out;
    }
}
