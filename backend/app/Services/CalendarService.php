<?php

namespace App\Services;

use App\Models\AfterSale;
use App\Models\Client;
use App\Models\Policy;
use App\Models\PolicyDelivery;
use App\Models\PolicyReview;
use App\Models\User;
use App\Support\Errors;
use App\Support\Manila;
use App\Support\Premiums;

/**
 * The Calendar page: everything with a date, for a range of days (a month view asks for up to 6 weeks) —
 * appointments, tasks, premiums still to pay, client birthdays, policy anniversaries, policy reviews, deliveries and
 * after-sales follow-ups. Same rules as their own pages (e.g. a premium is "overdue" exactly as in Premium Payments).
 */
final class CalendarService
{
    public const MAX_DAYS = 62;

    private const AFTER_SALES = [
        'welcome_call' => 'Welcome call', 'thank_you' => 'Thank-you note', 'check_in' => 'Check-in',
        'service_request' => 'Service request', 'customer_info_update' => 'Customer info update', 'claim_assistance' => 'Claim assistance',
    ];

    private readonly AdvisorData $d;

    public function __construct(User $user)
    {
        $this->d = new AdvisorData($user);
    }

    /** @return array<int, array<string, mixed>> events from $from to $to (Y-m-d, inclusive), by date then time */
    public function events(string $from, string $to): array
    {
        if (! self::isDate($from) || ! self::isDate($to) || $to < $from) {
            Errors::fail('from', 'Choose a valid date range.');
        }
        if (Manila::diffDays($from, $to) > self::MAX_DAYS) {
            Errors::fail('to', 'Show at most '.self::MAX_DAYS.' days at a time.');
        }
        $today = Manila::today();
        $in = fn (?string $iso) => $iso !== null && $iso >= $from && $iso <= $to;
        $name = fn (?Client $c, ?string $fallback = null) => $c ? ClientService::fullName($c) : ($fallback ?: null);
        $events = [];

        foreach ($this->d->appointments() as $a) {
            $iso = $a->date->toDateString();
            if ($in($iso)) {
                // Opens in the Calendar itself (details, link to the client, delete): there is no list of appointments elsewhere.
                $events[] = ['id' => "appt-{$a->id}", 'kind' => 'appointment', 'date' => $iso, 'time' => $a->time ? substr((string) $a->time, 0, 5) : null,
                    'title' => $a->title, 'detail' => $a->type.($a->detail ? " · {$a->detail}" : ''), 'clientName' => $name($a->client, $a->contact_name),
                    'clientId' => $a->client ? (string) $a->client->id : null, 'appointmentId' => (string) $a->id, 'appointmentType' => $a->type,
                    'notes' => $a->detail, 'href' => $a->client ? "/clients/{$a->client->id}" : '/calendar?day='.$iso,
                    'done' => $a->completed_at !== null, 'overdue' => $a->completed_at === null && $iso < $today];
            }
        }

        foreach ($this->d->tasks() as $t) {
            $iso = $t->due_date->toDateString();
            if ($in($iso)) {
                $done = $t->status === 'Completed';
                // Straight to the right Tasks tab, already searched, so the task is on screen.
                $tab = $done ? 'completed' : ($iso < $today ? 'overdue' : ($iso === $today ? 'today' : 'upcoming'));
                $events[] = ['id' => "task-{$t->id}", 'kind' => 'task', 'date' => $iso, 'time' => $t->due_time ? substr((string) $t->due_time, 0, 5) : null,
                    'title' => $t->title, 'detail' => $t->category.' · '.$t->priority.' priority', 'clientName' => $name($t->client, $t->contact_name),
                    'clientId' => $t->client ? (string) $t->client->id : null,
                    'href' => '/tasks?'.http_build_query(['tab' => $tab, 'q' => $t->title]), 'done' => $done, 'overdue' => ! $done && $iso < $today];
            }
        }

        foreach ($this->d->liveInstallments() as $i) {
            $iso = Premiums::dueDate($i);
            if ($in($iso) && ! $i->waived && Premiums::balance($i) > 0) {
                $p = $i->policy;
                $events[] = ['id' => "prem-{$i->id}", 'kind' => 'premium', 'date' => $iso, 'title' => 'Premium due · '.$p->policy_number,
                    'detail' => PaymentService::peso(Premiums::balance($i)).' · '.$p->product_name, 'clientName' => $name($p->client),
                    'href' => '/payments', 'overdue' => Premiums::isOverdue($i, $today)];
            }
        }

        $years = range((int) substr($from, 0, 4), (int) substr($to, 0, 4));
        foreach ($this->d->clients as $c) {
            if ($c->archived_at || $c->status === 'inactive' || ! $c->birth_date) {
                continue;
            }
            foreach ($years as $y) {
                $iso = self::onYear($c->birth_date->toDateString(), $y);
                if ($in($iso)) {
                    $age = $y - (int) $c->birth_date->format('Y');
                    $events[] = ['id' => "bday-{$c->id}-{$y}", 'kind' => 'birthday', 'date' => $iso, 'title' => ClientService::fullName($c)." turns {$age}",
                        'clientName' => ClientService::fullName($c), 'href' => "/clients/{$c->id}"];
                }
            }
        }

        foreach ($this->d->policies as $p) {
            if (! $p->isActive() || ! $p->client || ! $p->issue_date) {
                continue;
            }
            foreach ($years as $y) {
                $count = $y - (int) $p->issue_date->format('Y');
                $iso = self::onYear($p->issue_date->toDateString(), $y);
                if ($count >= 1 && $in($iso)) {
                    $events[] = ['id' => "anniv-{$p->id}-{$y}", 'kind' => 'anniversary', 'date' => $iso, 'title' => $count.self::ordinal($count).' policy anniversary',
                        'detail' => "{$p->product_name} · {$p->policy_number}", 'clientName' => $name($p->client), 'href' => "/policies/{$p->id}"];
                }
            }
        }

        $policyIds = $this->d->policies->keys();
        $policy = fn (int $id): ?Policy => $this->d->policies->get($id);
        foreach (PolicyReview::query()->whereIn('policy_id', $policyIds)->whereIn('status', ['to_schedule', 'scheduled'])->get() as $r) {
            $scheduled = $r->status === 'scheduled' && $r->scheduled_date;
            $iso = ($scheduled ? $r->scheduled_date : $r->due_date)->toDateString();
            $p = $policy($r->policy_id);
            if ($in($iso) && $p) {
                $events[] = ['id' => "review-{$r->id}", 'kind' => 'review', 'date' => $iso, 'title' => ($scheduled ? 'Policy review' : 'Policy review due').' · '.$p->policy_number,
                    'detail' => $scheduled ? 'Scheduled' : 'Not scheduled yet', 'clientName' => $name($p->client), 'href' => '/policy-review',
                    'overdue' => ! $scheduled && $iso < $today];
            }
        }

        foreach (PolicyDelivery::query()->whereIn('policy_id', $policyIds)->where('status', 'scheduled')->whereNotNull('scheduled_date')->get() as $dl) {
            $iso = $dl->scheduled_date->toDateString();
            $p = $policy($dl->policy_id);
            if ($in($iso) && $p) {
                $events[] = ['id' => "delivery-{$dl->id}", 'kind' => 'delivery', 'date' => $iso, 'title' => 'Policy delivery · '.$p->policy_number,
                    'detail' => $p->product_name, 'clientName' => $name($p->client), 'href' => '/policy-delivery'];
            }
        }

        foreach (AfterSale::ownedBy($this->d->user)->where('status', 'open')->get() as $s) {
            $iso = $s->due_date->toDateString();
            if ($in($iso)) {
                $events[] = ['id' => "after-{$s->id}", 'kind' => 'after_sales', 'date' => $iso, 'title' => self::AFTER_SALES[$s->type] ?? 'After-sales follow-up',
                    'detail' => $s->notes ?: null, 'clientName' => $name($this->d->clients->get($s->client_id)), 'href' => '/after-sales', 'overdue' => $iso < $today];
            }
        }

        usort($events, fn ($a, $b) => strcmp($a['date'], $b['date']) ?: strcmp($a['time'] ?? '99', $b['time'] ?? '99') ?: strcmp($a['title'], $b['title']));

        return array_map(fn ($e) => array_filter($e, fn ($v) => $v !== null && $v !== false), $events);
    }

    /** The same month/day in another year (29 Feb → 28 Feb when that year has none). */
    private static function onYear(string $source, int $year): string
    {
        [, $m, $day] = array_map('intval', explode('-', $source));
        if ($m === 2 && $day === 29 && ! checkdate(2, 29, $year)) {
            $day = 28;
        }

        return sprintf('%04d-%02d-%02d', $year, $m, $day);
    }

    private static function isDate(string $s): bool
    {
        return (bool) preg_match('/^\d{4}-\d{2}-\d{2}$/', $s) && checkdate((int) substr($s, 5, 2), (int) substr($s, 8, 2), (int) substr($s, 0, 4));
    }

    private static function ordinal(int $n): string
    {
        return in_array($n % 100, [11, 12, 13], true) ? 'th' : (['th', 'st', 'nd', 'rd'][$n % 10] ?? 'th');
    }
}
