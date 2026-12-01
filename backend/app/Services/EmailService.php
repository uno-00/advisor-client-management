<?php

namespace App\Services;

use App\Exceptions\BusinessRuleException;
use App\Mail\AdvisorEmail;
use App\Models\Client;
use App\Models\EmailMessage;
use App\Models\EmailTemplate;
use App\Models\Installment;
use App\Models\Policy;
use App\Models\User;
use App\Support\Errors;
use App\Support\Manila;
use App\Support\Premiums;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Mail;

/**
 * Email Center (port of src/services/adapters/mock/emailCenter.ts). Nothing is sent without the advisor's approval
 * (BR-SAFE-02, BR-EML-01). Phase 2: "send" records the email as sent but does not deliver it — real delivery
 * (SMTP / mail provider) is a later phase, so no email leaves the server yet.
 */
final class EmailService
{
    public const CATEGORIES = ['birthday', 'anniversary', 'premium_reminder', 'policy_review', 'delivery', 'after_sales', 'general'];

    public const VARS = ['first_name', 'policy_number', 'due_date', 'amount', 'advisor_name'];

    /** Starter templates every advisor gets the first time the Email Center is opened (editable/deletable). */
    public const DEFAULT_TEMPLATES = [
        ['name' => 'Birthday greeting', 'category' => 'birthday', 'subject' => 'Happy birthday, {{first_name}}!', 'body' => "Hi {{first_name}},\n\nWishing you a wonderful birthday filled with good health and joy. Thank you for trusting me with your family’s protection.\n\nWarm regards,\n{{advisor_name}}"],
        ['name' => 'Policy anniversary', 'category' => 'anniversary', 'subject' => 'Happy policy anniversary, {{first_name}}', 'body' => "Hi {{first_name}},\n\nToday marks another year with your policy {{policy_number}}. Thank you for staying protected. I would be glad to schedule a short review whenever you are free.\n\nWarm regards,\n{{advisor_name}}"],
        ['name' => 'Premium reminder', 'category' => 'premium_reminder', 'subject' => 'Friendly reminder: premium due {{due_date}}', 'body' => "Hi {{first_name}},\n\nThis is a gentle reminder that the premium of {{amount}} for policy {{policy_number}} is due on {{due_date}}. If you have already paid, please disregard this message.\n\nThank you,\n{{advisor_name}}"],
        ['name' => 'Premium past due', 'category' => 'premium_reminder', 'subject' => 'Premium for policy {{policy_number}} is past due', 'body' => "Hi {{first_name}},\n\nOur records show the premium of {{amount}} for policy {{policy_number}} was due on {{due_date}} and is still unpaid. Please let me know if you need help with the payment options.\n\nThank you,\n{{advisor_name}}"],
        ['name' => 'Policy review invitation', 'category' => 'policy_review', 'subject' => 'Let’s review your coverage, {{first_name}}', 'body' => "Hi {{first_name}},\n\nIt is a good time to review your policy {{policy_number}} to make sure it still fits your needs. May I set a 20-minute call or meeting this week?\n\nBest,\n{{advisor_name}}"],
        ['name' => 'Policy delivery schedule', 'category' => 'delivery', 'subject' => 'Your policy is ready for delivery', 'body' => "Hi {{first_name}},\n\nYour policy {{policy_number}} is ready. When would be a good time for me to deliver it and walk you through the details?\n\nBest,\n{{advisor_name}}"],
        ['name' => 'Thank you after purchase', 'category' => 'after_sales', 'subject' => 'Thank you, {{first_name}}', 'body' => "Hi {{first_name}},\n\nThank you for choosing to protect your family. Please reach out any time you have questions about your policy.\n\nWarm regards,\n{{advisor_name}}"],
        ['name' => 'General follow-up', 'category' => 'general', 'subject' => 'Checking in', 'body' => "Hi {{first_name}},\n\nJust checking in to see how you are doing and whether there is anything I can help with.\n\nBest,\n{{advisor_name}}"],
    ];

    public function __construct(private readonly User $user, private readonly AuditLogger $audit) {}

    // ------------------------------------------------------------------ helpers

    public static function render(string $text, array $vars): string
    {
        return preg_replace_callback('/{{\s*([a-z_]+)\s*}}/', fn ($m) => array_key_exists($m[1], $vars) ? (string) $vars[$m[1]] : $m[0], $text);
    }

    public static function unknownPlaceholders(string $text): array
    {
        preg_match_all('/{{\s*([a-zA-Z_]+)\s*}}/', $text, $m);

        return array_values(array_unique(array_diff($m[1], self::VARS)));
    }

    private function checkText(Errors $e, string $subject, string $body): void
    {
        if (trim($subject) === '') {
            $e->add('subject', 'Enter a subject.');
        } elseif (mb_strlen($subject) > 150) {
            $e->add('subject', 'Keep the subject under 150 characters.');
        }
        if (trim($body) === '') {
            $e->add('body', 'Write the message.');
        } elseif (mb_strlen($body) > 5000) {
            $e->add('body', 'Keep the message under 5,000 characters.');
        }
        $unknown = self::unknownPlaceholders("{$subject}\n{$body}");
        if ($unknown && ! $e->has('body')) {
            $e->add('body', 'Unknown placeholder: '.implode(', ', array_map(fn ($u) => '{{'.$u.'}}', $unknown)).'.');
        }
    }

    public static function formatDate(string $iso): string
    {
        return Carbon::parse($iso)->format('M j, Y');
    }

    /** Placeholder values for the client's next unpaid installment, else their first active policy. */
    public function policyVars(Client $c): ?array
    {
        $active = Policy::ownedBy($this->user)->where('client_id', $c->id)->whereIn('status', Policy::ACTIVE_STATUSES)->with('installments.payments')->orderBy('id')->get();
        if ($active->isEmpty()) {
            return null;
        }
        $unpaid = $active->flatMap(fn ($p) => $p->installments)->filter(fn (Installment $i) => ! $i->waived && Premiums::balance($i) > 0)->sortBy(fn ($i) => $i->due_date->toDateString())->first();
        $policy = $unpaid ? $active->firstWhere('id', $unpaid->policy_id) : $active->first();

        return ['policy_number' => $policy->policy_number, 'due_date' => $unpaid ? self::formatDate($unpaid->due_date->toDateString()) : '', 'amount' => PaymentService::peso($unpaid ? Premiums::balance($unpaid) : $policy->premium_cents)];
    }

    public static function present(EmailMessage $d, bool $withClientName = true): array
    {
        $row = array_filter([
            'id' => (string) $d->id,
            'clientId' => (string) $d->client_id,
            'to' => $d->to_email,
            'subject' => $d->subject,
            'status' => $d->status,
            'source' => $d->source,
            'relatedInstallmentId' => $d->related_installment_id ? (string) $d->related_installment_id : null,
            'createdAt' => $d->created_at?->toIso8601String(),
            'kind' => $d->kind,
            'body' => $d->body,
            'templateId' => $d->template_id ? (string) $d->template_id : null,
            // Send-at moment in Manila time, e.g. 2026-12-05T15:30.
            'scheduledFor' => $d->scheduled_for?->copy()->setTimezone('Asia/Manila')->format('Y-m-d\TH:i'),
            'sentAt' => $d->sent_at?->toIso8601String(),
            'relatedKey' => $d->related_key,
            'rejectedReason' => $d->rejected_reason,
        ], fn ($v) => $v !== null);
        if ($withClientName) {
            $row['clientName'] = $d->client ? ClientService::fullName($d->client) : 'Unknown client';
        }

        return $row;
    }

    public static function presentTemplate(EmailTemplate $t): array
    {
        return ['id' => (string) $t->id, 'name' => $t->name, 'category' => $t->category, 'subject' => $t->subject, 'body' => $t->body];
    }

    public function find(string $id): EmailMessage
    {
        return EmailMessage::ownedBy($this->user)->with('client')->find($id) ?? throw (new ModelNotFoundException)->setModel(EmailMessage::class);
    }

    private function needsPending(EmailMessage $d): void
    {
        if ($d->status !== 'pending_approval') {
            throw new BusinessRuleException('BR-EML-01', 'Only drafts waiting for approval can be changed this way.');
        }
    }

    private function newDraft(Client $c, array $attrs): EmailMessage
    {
        $d = new EmailMessage(array_merge(['client_id' => $c->id, 'to_email' => (string) $c->email, 'status' => 'pending_approval'], $attrs));
        $d->user_id = $this->user->id;
        $d->save();
        $d->setRelation('client', $c);

        return $d;
    }

    // ------------------------------------------------------------------ templates

    /** @return Collection<int, EmailTemplate> */
    public function templateModels(): Collection
    {
        $q = EmailTemplate::ownedBy($this->user);
        if (! (clone $q)->exists()) {
            foreach (self::DEFAULT_TEMPLATES as $t) {
                $m = new EmailTemplate($t);
                $m->user_id = $this->user->id;
                $m->save();
            }
        }

        return EmailTemplate::ownedBy($this->user)->orderBy('category')->orderBy('name')->get();
    }

    public function templates(): array
    {
        return $this->templateModels()->map(fn ($t) => self::presentTemplate($t))->all();
    }

    public function templateFor(string $category): EmailTemplate
    {
        $all = $this->templateModels();

        return $all->firstWhere('category', $category) ?? $all->first() ?? throw new BusinessRuleException('BR-EML-02', 'Add an email template first.');
    }

    public function saveTemplate(array $in): EmailTemplate
    {
        $e = new Errors;
        $subject = (string) ($in['subject'] ?? '');
        $body = (string) ($in['body'] ?? '');
        $this->checkText($e, $subject, $body);
        $name = trim((string) ($in['name'] ?? ''));
        $id = $in['id'] ?? null;
        if (mb_strlen($name) < 2 || mb_strlen($name) > 60) {
            $e->add('name', 'Name the template (2–60 characters).');
        } elseif (EmailTemplate::ownedBy($this->user)->whereRaw('LOWER(name) = ?', [mb_strtolower($name)])->when($id, fn ($q) => $q->whereKeyNot($id))->exists()) {
            $e->add('name', 'A template with this name already exists.');
        }
        if (! in_array($in['category'] ?? '', self::CATEGORIES, true)) {
            $e->add('category', 'Choose a category.');
        }
        $e->throwIfAny();
        $tpl = $id ? (EmailTemplate::ownedBy($this->user)->find($id) ?? throw (new ModelNotFoundException)->setModel(EmailTemplate::class)) : new EmailTemplate;
        $tpl->fill(['name' => $name, 'category' => $in['category'], 'subject' => trim($subject), 'body' => $body]);
        $tpl->user_id = $this->user->id;
        $tpl->save();

        return $tpl;
    }

    public function removeTemplate(string $id): void
    {
        $tpl = EmailTemplate::ownedBy($this->user)->find($id) ?? throw (new ModelNotFoundException)->setModel(EmailTemplate::class);
        $tpl->delete();
    }

    // ------------------------------------------------------------------ drafts

    public function drafts(array $p): array
    {
        $q = mb_strtolower(trim((string) ($p['q'] ?? '')));
        $status = $p['status'] ?? 'all';
        $rows = EmailMessage::ownedBy($this->user)->with('client')->get()
            ->map(fn ($d) => self::present($d))
            ->filter(fn ($r) => ! $status || $status === 'all' || $r['status'] === $status)
            ->filter(fn ($r) => $q === '' || str_contains(mb_strtolower("{$r['clientName']} {$r['subject']}"), $q))
            ->values()->all();
        usort($rows, fn ($a, $b) => strcmp($b['sentAt'] ?? $b['createdAt'], $a['sentAt'] ?? $a['createdAt']) ?: ((int) $b['id'] <=> (int) $a['id']));

        return $rows;
    }

    public function compose(array $in): array
    {
        $e = new Errors;
        $subject = (string) ($in['subject'] ?? '');
        $body = (string) ($in['body'] ?? '');
        $this->checkText($e, $subject, $body);
        $ids = array_values(array_unique(array_map('strval', (array) ($in['clientIds'] ?? []))));
        if (! $ids) {
            $e->add('clientIds', 'Choose at least one recipient.');
        } elseif (count($ids) > 50) {
            $e->add('clientIds', 'Choose at most 50 recipients at a time.');
        }
        $sched = ($in['scheduledFor'] ?? null) ? self::scheduleMoment($in['scheduledFor'], $e) : null;
        $found = Client::ownedBy($this->user)->whereIn('id', $ids)->get()->keyBy(fn ($c) => (string) $c->id);
        $recipients = collect($ids)->map(fn ($id) => $found->get($id));
        if (! $e->has('clientIds')) {
            $missing = $recipients->filter(fn ($c) => ! $c || $c->archived_at || ! $c->email)->map(fn ($c) => $c ? ClientService::fullName($c) : 'Unknown')->values();
            if ($missing->isNotEmpty()) {
                $e->add('clientIds', 'No email address: '.$missing->take(3)->implode(', ').($missing->count() > 3 ? '…' : '').'.');
            }
        }
        $usesPolicyVars = (bool) preg_match('/{{\s*(policy_number|due_date|amount)\s*}}/', "{$subject}\n{$body}");
        $varsByClient = [];
        if (! $e->has('clientIds') && $ids) {
            foreach ($recipients as $c) {
                $varsByClient[$c->id] = $this->policyVars($c);
            }
            if ($usesPolicyVars) {
                $none = $recipients->filter(fn ($c) => ! $varsByClient[$c->id])->map(fn ($c) => ClientService::fullName($c))->values();
                if ($none->isNotEmpty()) {
                    $e->add('body', 'These recipients have no active policy for the policy placeholders: '.$none->take(3)->implode(', ').($none->count() > 3 ? '…' : '').'.');
                }
            }
        }
        $e->throwIfAny();

        $kind = in_array($in['kind'] ?? '', self::CATEGORIES, true) ? $in['kind'] : 'general';
        $tplId = isset($in['templateId']) && EmailTemplate::ownedBy($this->user)->whereKey($in['templateId'])->exists() ? (int) $in['templateId'] : null;
        $created = $recipients->map(function (Client $c) use ($subject, $body, $kind, $tplId, $sched, $varsByClient) {
            $vars = array_merge(['first_name' => $c->first_name, 'advisor_name' => $this->user->name], $varsByClient[$c->id] ?? []);

            return $this->newDraft($c, ['subject' => mb_substr(trim(self::render($subject, $vars)), 0, 150), 'body' => self::render($body, $vars), 'source' => 'manual', 'kind' => $kind, 'template_id' => $tplId, 'scheduled_for' => $sched ?: null]);
        });
        $n = $created->count();
        ActivityFeed::push($this->user, 'email', "{$n} ".($n === 1 ? 'email' : 'emails').' drafted — awaiting your approval');

        return $created->map(fn ($d) => self::present($d))->values()->all();
    }

    public function updateDraft(EmailMessage $d, array $in): void
    {
        $this->needsPending($d);
        $e = new Errors;
        $this->checkText($e, (string) ($in['subject'] ?? ''), (string) ($in['body'] ?? ''));
        $e->throwIfAny();
        $d->update(['subject' => trim($in['subject']), 'body' => $in['body']]);
    }

    /**
     * The send-at moment (date and time, Manila) as stored: in the app's timezone (UTC). Adds a field error when it
     * is not a valid date/time or has already passed. A date without a time means 8:00 AM.
     */
    private static function scheduleMoment(mixed $value, Errors $e): ?CarbonImmutable
    {
        $at = Manila::parseScheduleAt(is_string($value) ? $value : null);
        if (! $at) {
            $e->add('scheduledFor', 'Enter a valid date and time.');

            return null;
        }
        if ($at->lessThan(now()->subMinute())) {
            $e->add('scheduledFor', 'Choose a date and time that has not passed yet.');

            return null;
        }

        return $at->setTimezone(config('app.timezone'));
    }

    public function approve(EmailMessage $d, ?string $scheduledFor): void
    {
        $this->needsPending($d);
        if (! $d->to_email) {
            Errors::fail('to', 'This client has no email address.');
        }
        if ($scheduledFor) {
            $e = new Errors;
            $at = self::scheduleMoment($scheduledFor, $e);
            $e->throwIfAny();
            $d->scheduled_for = $at;
        }
        $d->status = 'approved';
        $d->approved_at = now();
        $d->approved_by = $this->user->id;
        $d->save();
        $this->audit->log('Approved email draft', $d->subject, $this->user);
    }

    public function reject(EmailMessage $d, ?string $reason): void
    {
        $this->needsPending($d);
        $d->update(['status' => 'rejected', 'rejected_reason' => mb_substr(trim((string) $reason), 0, 200) ?: null]);
        $this->audit->log('Rejected email draft', $d->subject, $this->user);
    }

    public function cancel(EmailMessage $d): void
    {
        if (! in_array($d->status, ['pending_approval', 'approved'], true)) {
            throw new BusinessRuleException('BR-EML-01', 'Only drafts that have not been sent can be cancelled.');
        }
        $d->update(['status' => 'cancelled']);
        $this->audit->log('Cancelled email draft', $d->subject, $this->user);
    }

    /** Only approved drafts (BR-SAFE-02). Phase 2: recorded as sent; no email is delivered yet. */
    public function send(EmailMessage $d): void
    {
        if ($d->status !== 'approved') {
            throw new BusinessRuleException('BR-SAFE-02', 'An email can only be sent after you have approved it.');
        }
        if (! filter_var($d->to_email, FILTER_VALIDATE_EMAIL)) {
            Errors::fail('to', 'This email has no valid recipient address. Edit the draft first.');
        }
        // Delivered through the configured mail service. If it fails, the email stays approved (nothing is
        // marked as sent) so it can be sent again once the problem is fixed.
        // Our own Message-ID (saved before sending) lets a client's reply be matched to this email; the first email
        // of a conversation names the thread.
        if (! $d->message_id) {
            $host = parse_url((string) config('app.url'), PHP_URL_HOST) ?: 'advisordesk.local';
            $d->message_id = 'advisordesk.'.$d->id.'.'.bin2hex(random_bytes(6)).'@'.$host;
        }
        $d->thread_key ??= $d->message_id;
        $d->save();
        try {
            Mail::to($d->to_email)->send(new AdvisorEmail(
                $this->user, $d->subject, (string) $d->body,
                messageId: $d->message_id,
                inReplyTo: $d->in_reply_to,
                references: $d->references ? explode(' ', $d->references) : [],
            ));
        } catch (\Throwable $e) {
            report($e);
            throw new BusinessRuleException('BR-EML-02', 'The email could not be sent. Check the email settings and your internet connection, then try again.', 502, null, 'email_failed');
        }
        $d->update(['status' => 'sent', 'sent_at' => now()]);
        if ($d->client) {
            $d->client->update(['last_contacted_at' => Manila::today()]);
        }
        ActivityFeed::push($this->user, 'email', 'Email sent to '.($d->client ? ClientService::fullName($d->client) : 'client').": {$d->subject}", $d->client_id);
        $this->audit->log(AdvisorEmail::deliveryConfigured() ? 'Sent email' : 'Sent email (recorded only — no email service is set up)', $d->subject, $this->user);
    }

    /** Prepares a premium-reminder draft (never sends). One pending reminder per installment (BR-DUP-01). */
    public function prepareReminderDraft(string $installmentId): EmailMessage
    {
        $inst = Installment::query()->whereKey($installmentId)->whereHas('policy', fn ($q) => $q->where('user_id', $this->user->id))->with(['payments', 'policy.client'])->first()
            ?? throw (new ModelNotFoundException)->setModel(Installment::class);
        $existing = EmailMessage::ownedBy($this->user)->with('client')->where('related_installment_id', $inst->id)->where('status', 'pending_approval')->first();
        if ($existing) {
            return $existing;
        }
        $owner = $inst->policy->client;
        if (! $owner->email) {
            Errors::fail('email', ClientService::fullName($owner).' has no email address. Add one to the client profile first.');
        }
        $overdue = Premiums::isOverdue($inst);
        $templates = $this->templateModels()->where('category', 'premium_reminder')->values();
        $tpl = ($overdue ? $templates->firstWhere('name', 'Premium past due') : null) ?? $templates->first();
        $vars = ['first_name' => $owner->first_name, 'advisor_name' => $this->user->name, 'policy_number' => $inst->policy->policy_number, 'due_date' => self::formatDate($inst->due_date->toDateString()), 'amount' => PaymentService::peso(Premiums::balance($inst))];
        $draft = $this->newDraft($owner, [
            'subject' => $tpl ? mb_substr(self::render($tpl->subject, $vars), 0, 150) : "Premium reminder for policy {$inst->policy->policy_number}",
            'body' => $tpl ? self::render($tpl->body, $vars) : null,
            'source' => 'dashboard', 'kind' => 'premium_reminder', 'template_id' => $tpl?->id, 'related_installment_id' => $inst->id,
        ]);
        ActivityFeed::push($this->user, 'email', 'Premium reminder draft prepared for '.ClientService::fullName($owner).' — awaiting your approval', $owner->id);

        return $draft;
    }
}
