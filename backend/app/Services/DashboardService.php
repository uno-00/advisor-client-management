<?php

namespace App\Services;

use App\Mail\AdvisorEmail;
use App\Models\Client;
use App\Models\EmailReply;
use App\Models\Installment;
use App\Models\Opportunity;
use App\Models\Policy;
use App\Models\Task;
use App\Support\Manila;
use App\Support\Premiums;
use Illuminate\Support\Collection;

/**
 * Dashboard figures — line-for-line port of src/services/adapters/mock/selectors.ts. The KPI definitions are
 * documented in the React app's types/dashboard.ts; the UI never computes statistics itself.
 */
final class DashboardService
{
    public const STAGE_LABEL = ['lead' => 'Lead', 'initial_contact' => 'Initial Contact', 'needs_analysis' => 'Needs Analysis', 'presentation' => 'Presentation', 'follow_up' => 'Follow-up', 'application' => 'Application', 'closed_won' => 'Closed Won', 'closed_lost' => 'Closed Lost'];

    public const PRODUCT_LABEL = ['life' => 'Life Insurance', 'investment_linked' => 'Investment-Linked', 'health' => 'Health', 'education' => 'Education', 'other' => 'Other'];

    private string $today;

    public function __construct(private readonly AdvisorData $d)
    {
        $this->today = Manila::today();
    }

    /** APE (centavos) of policies issued within [from, to]. */
    private function apeIssued(string $from, string $to): int
    {
        return (int) $this->d->policies
            ->filter(fn (Policy $p) => ($iso = $p->issue_date->toDateString()) >= $from && $iso <= $to && ! in_array($p->status, ['declined', 'cancelled'], true))
            ->sum(fn (Policy $p) => Premiums::annual($p->premium_cents, $p->mode));
    }

    public function anticipatedLapseCount(?int $days = null): int
    {
        $days ??= $this->d->lapseThreshold();

        return $this->d->liveInstallments()
            ->filter(fn ($i) => Premiums::isOverdue($i, $this->today) && Premiums::daysOverdue($i, $this->today) >= $days)
            ->pluck('policy_id')->unique()->count();
    }

    public function tasksDueCount(): int
    {
        return $this->d->tasks()->filter(fn (Task $t) => $t->status === 'Pending' && $t->due_date->toDateString() <= $this->today)->count();
    }

    public function summary(): array
    {
        $today = $this->today;
        $monthStart = Manila::startOfMonth($today);
        $lastMonthEnd = Manila::addDays($monthStart, -1);
        $yearStart = substr($today, 0, 4).'-01-01';
        $live = $this->d->liveInstallments();
        $active = $this->d->policies->filter(fn (Policy $p) => $p->isActive());

        $pending = $live->filter(function (Installment $i) use ($today) {
            $s = Premiums::status($i, $today);
            if ($s === 'pending_verification') {
                return true;
            }

            return in_array($s, ['not_yet_due', 'partial'], true) && ! Premiums::isOverdue($i, $today) && Manila::diffDays($today, $i->due_date->toDateString()) <= 30;
        });
        $overdue = $live->filter(fn ($i) => Premiums::isOverdue($i, $today));
        $collected = (int) $this->d->installments->flatMap(fn ($i) => $i->payments)
            ->filter(fn ($p) => ($iso = $p->paid_on->toDateString()) >= $monthStart && $iso <= $today)->sum('amount_cents');

        $within30 = function (string $iso) {
            $n = Manila::daysFromToday($iso);

            return $n >= 0 && $n <= 30;
        };
        $birthdays = $this->d->clients->filter(fn (Client $c) => $c->archived_at === null && $c->status !== 'inactive' && $c->birth_date && $within30(Manila::nextOccurrence($c->birth_date->toDateString(), $today)['date']))->count();
        $renewals = $active->filter(function (Policy $p) use ($today, $within30) {
            $occ = Manila::nextOccurrence($p->issue_date->toDateString(), $today);

            return $occ['count'] >= 1 && $within30($occ['date']);
        })->count();

        $monthApe = $this->apeIssued($monthStart, $today);
        $target = $this->d->monthlyTarget();
        $ytd = $this->apeIssued($yearStart, $today);
        $records = $this->d->clients->filter(fn ($c) => AdvisorData::isClientRecord($c));
        $tasks = $this->d->tasks();

        return [
            'generatedAt' => now()->toIso8601String(),
            'totalClients' => ['value' => $records->count(), 'previous' => $records->filter(fn ($c) => $this->d->clientSince($c) <= $lastMonthEnd)->count()],
            'activePolicies' => ['value' => $active->count(), 'previous' => $active->filter(fn ($p) => $p->issue_date->toDateString() <= $lastMonthEnd)->count()],
            'totalPremiums' => ['annualCents' => (int) $active->sum(fn ($p) => Premiums::annual($p->premium_cents, $p->mode)), 'collectedThisMonthCents' => $collected],
            'pendingPayments' => ['count' => $pending->count(), 'amountCents' => (int) $pending->sum(fn ($i) => Premiums::status($i, $today) === 'pending_verification' ? Premiums::paid($i) : Premiums::balance($i))],
            'overduePayments' => ['count' => $overdue->count(), 'amountCents' => (int) $overdue->sum(fn ($i) => Premiums::balance($i))],
            'upcomingRenewals' => ['count' => $renewals],
            'upcomingBirthdays' => ['count' => $birthdays],
            'tasks' => [
                'dueToday' => $tasks->filter(fn ($t) => $t->status === 'Pending' && $t->due_date->toDateString() === $today)->count(),
                'overdue' => $tasks->filter(fn ($t) => $t->status === 'Pending' && $t->due_date->toDateString() < $today)->count(),
                'completedToday' => $tasks->filter(fn ($t) => $t->status === 'Completed' && $t->due_date->toDateString() === $today)->count(),
            ],
            'sales' => [
                'apeThisMonthCents' => $monthApe,
                'targetCents' => $target,
                'attainmentPct' => $target > 0 ? (int) round($monthApe / $target * 100) : 0,
                'ytdCents' => $ytd,
                'ytdTargetCents' => $target * (int) substr($today, 5, 2),
            ],
        ];
    }

    public static function pipelineSummary(Collection $opps): array
    {
        return collect(['lead', 'initial_contact', 'needs_analysis', 'presentation', 'follow_up', 'application', 'closed_won'])
            ->map(function ($stage) use ($opps) {
                $items = $opps->filter(fn (Opportunity $o) => $o->stage === $stage);

                return ['stage' => $stage, 'label' => self::STAGE_LABEL[$stage], 'count' => $items->count(), 'valueCents' => (int) $items->sum('expected_premium_cents')];
            })->all();
    }

    private static function ordinal(int $n): string
    {
        $v = $n % 100;
        if ($v >= 11 && $v <= 13) {
            return 'th';
        }

        return [1 => 'st', 2 => 'nd', 3 => 'rd'][$n % 10] ?? 'th';
    }

    public function upcomingEvents(int $days = 14): array
    {
        $today = $this->today;
        $events = [];
        foreach ($this->d->clients as $c) {
            if ($c->archived_at || $c->status === 'inactive' || ! $c->birth_date) {
                continue;
            }
            $occ = Manila::nextOccurrence($c->birth_date->toDateString(), $today);
            if (Manila::diffDays($today, $occ['date']) <= $days) {
                $events[] = ['id' => "bday_{$c->id}", 'type' => 'Birthday', 'title' => "Turns {$occ['count']}", 'clientName' => ClientService::fullName($c), 'date' => $occ['date']];
            }
        }
        foreach ($this->d->policies as $p) {
            if (! $p->isActive() || ! $p->client) {
                continue;
            }
            $occ = Manila::nextOccurrence($p->issue_date->toDateString(), $today);
            if ($occ['count'] >= 1 && Manila::diffDays($today, $occ['date']) <= $days) {
                $events[] = ['id' => "anniv_{$p->id}", 'type' => 'Policy Anniversary', 'title' => $occ['count'].self::ordinal($occ['count']).' policy anniversary', 'clientName' => ClientService::fullName($p->client), 'date' => $occ['date'], 'detail' => "{$p->product_name} · {$p->policy_number}"];
            }
        }
        foreach ($this->d->appointments() as $a) {
            $iso = $a->date->toDateString();
            if ($a->completed_at === null && Manila::daysFromToday($iso) >= 0 && Manila::diffDays($today, $iso) <= $days) {
                $events[] = array_filter(['id' => "appt_{$a->id}", 'type' => $a->type, 'title' => $a->title, 'clientName' => $a->client ? ClientService::fullName($a->client) : (string) $a->contact_name, 'date' => $iso, 'detail' => $a->detail], fn ($v) => $v !== null);
            }
        }
        usort($events, fn ($a, $b) => strcmp($a['date'], $b['date']) ?: strcmp($a['clientName'], $b['clientName']));

        return $events;
    }

    public function premiumsDue(int $windowDays = 14): array
    {
        $today = $this->today;
        $drafts = $this->d->pendingDrafts()->whereNotNull('related_installment_id')->keyBy('related_installment_id');
        $rows = $this->d->liveInstallments()
            ->filter(function (Installment $i) use ($today, $windowDays) {
                $s = Premiums::status($i, $today);
                if ($s === 'paid' || $s === 'pending_verification') {
                    return false;
                }

                return Premiums::isOverdue($i, $today) || Manila::diffDays($today, $i->due_date->toDateString()) <= $windowDays;
            })
            ->map(function (Installment $i) use ($today, $drafts) {
                $p = $i->policy;
                $c = $p->client;

                return array_filter([
                    'installmentId' => (string) $i->id, 'clientId' => (string) $c->id, 'clientName' => ClientService::fullName($c),
                    'policyNumber' => $p->policy_number, 'productName' => $p->product_name, 'mode' => $p->mode,
                    'amountCents' => Premiums::balance($i), 'dueDate' => $i->due_date->toDateString(), 'status' => Premiums::status($i, $today),
                    'reminderDraftId' => ($dr = $drafts->get($i->id)) ? (string) $dr->id : null,
                ], fn ($v) => $v !== null);
            })->values()->all();
        usort($rows, fn ($a, $b) => strcmp($a['dueDate'], $b['dueDate']));

        return $rows;
    }

    public function panels(): array
    {
        $today = $this->today;
        $byDue = fn ($a, $b) => strcmp($a['dueDate'], $b['dueDate']) ?: strcmp($a['dueTime'] ?? '99', $b['dueTime'] ?? '99');
        $tasks = $this->d->tasks();
        $todayTasks = $tasks->filter(fn ($t) => $t->due_date->toDateString() === $today)->map(fn ($t) => TaskService::present($t))->values()->all();
        $overdue = $tasks->filter(fn ($t) => $t->status === 'Pending' && $t->due_date->toDateString() < $today)->map(fn ($t) => TaskService::present($t))->values()->all();
        usort($todayTasks, $byDue);
        usort($overdue, $byDue);

        return [
            'tasksToday' => $todayTasks,
            'tasksOverdue' => $overdue,
            'events' => array_slice($this->upcomingEvents(14), 0, 8),
            'premiums' => array_slice($this->premiumsDue(14), 0, 8),
            'activities' => $this->d->recentActivities(8)->map(fn ($a) => ActivityFeed::present($a))->values()->all(),
            'pipeline' => self::pipelineSummary($this->d->opportunities()),
        ];
    }

    public function charts(): array
    {
        $today = $this->today;
        $records = $this->d->clients->filter(fn ($c) => AdvisorData::isClientRecord($c));
        $clientGrowth = [];
        for ($k = 0; $k < 12; $k++) {
            $first = Manila::startOfMonth(Manila::addMonths($today, $k - 11));
            $last = Manila::endOfMonth($first);
            $clientGrowth[] = [
                'month' => Manila::monthLabel(Manila::monthKey($first)),
                'newClients' => $records->filter(fn ($c) => ($s = $this->d->clientSince($c)) >= $first && $s <= $last)->count(),
                'totalClients' => $records->filter(fn ($c) => $this->d->clientSince($c) <= $last)->count(),
            ];
        }

        $counts = $this->d->policies->filter(fn (Policy $p) => $p->isActive())->countBy('product_type')->sortDesc();
        $distribution = $counts->map(fn ($n, $type) => ['type' => $type, 'label' => self::PRODUCT_LABEL[$type] ?? 'Other', 'count' => $n])->values()->all();

        $monthlySales = [];
        for ($k = 0; $k < 6; $k++) {
            $first = Manila::startOfMonth(Manila::addMonths($today, $k - 5));
            $monthlySales[] = ['month' => Manila::monthLabel(Manila::monthKey($first)), 'apeCents' => $this->apeIssued($first, Manila::endOfMonth($first)), 'targetCents' => $this->d->monthlyTarget()];
        }

        $taskCompletion = [];
        $tasks = $this->d->tasks();
        for ($k = 0; $k < 4; $k++) {
            $end = Manila::addDays($today, -7 * (3 - $k));
            $start = Manila::addDays($end, -6);
            $in = $tasks->filter(fn ($t) => ($iso = $t->due_date->toDateString()) >= $start && $iso <= $end);
            $taskCompletion[] = ['week' => 'Wk '.($k + 1), 'completed' => $in->where('status', 'Completed')->count(), 'pending' => $in->where('status', '!=', 'Completed')->count()];
        }

        return ['clientGrowth' => $clientGrowth, 'policyDistribution' => $distribution, 'monthlySales' => $monthlySales, 'taskCompletion' => $taskCompletion];
    }

    public function systemStatus(): array
    {
        return [
            'automationPaused' => (bool) $this->d->user->settingsOrDefault()->automation_paused,
            'pendingApprovals' => $this->d->pendingDrafts()->count(),
            'anticipatedLapses' => $this->anticipatedLapseCount(),
            'tasksDue' => $this->tasksDueCount(),
            // false while no email service is set up (MAIL_MAILER=log): "Send" then only records the email.
            'emailDelivery' => AdvisorEmail::deliveryConfigured(),
            'unreadReplies' => EmailReply::ownedBy($this->d->user)->whereNull('read_at')->count(),
        ];
    }

    public function search(string $query): array
    {
        $q = mb_strtolower(trim($query));
        if ($q === '') {
            return [];
        }
        $hits = [];
        $clients = $this->d->clients->filter(fn ($c) => $c->archived_at === null && str_contains(mb_strtolower(ClientService::fullName($c).' '.$c->phone.' '.$c->email), $q))->take(5);
        foreach ($clients as $c) {
            $hits[] = ['id' => (string) $c->id, 'label' => ClientService::fullName($c), 'sublabel' => ($c->status === 'prospect' ? 'Prospect' : 'Client').' · '.($c->phone ?? $c->email ?? ''), 'group' => 'Clients', 'href' => "/clients/{$c->id}"];
        }
        foreach ($this->d->policies->filter(fn ($p) => str_contains(mb_strtolower("{$p->policy_number} {$p->product_name}"), $q))->take(5) as $p) {
            $hits[] = ['id' => (string) $p->id, 'label' => $p->policy_number, 'sublabel' => $p->product_name.' · '.ClientService::fullName($p->client), 'group' => 'Policies', 'href' => "/policies/{$p->id}"];
        }
        foreach ($this->d->tasks()->map(fn ($t) => TaskService::present($t))->filter(fn ($t) => str_contains(mb_strtolower($t['title'].' '.($t['clientName'] ?? '')), $q))->take(5) as $t) {
            $hits[] = ['id' => $t['id'], 'label' => $t['title'], 'sublabel' => 'Task · '.($t['clientName'] ?? 'No client'), 'group' => 'Tasks', 'href' => '/tasks'];
        }

        return $hits;
    }
}
