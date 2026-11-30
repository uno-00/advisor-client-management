<?php

namespace App\Services;

use App\Models\Policy;
use App\Support\Manila;
use App\Support\Premiums;

/** Reports & Analytics (port of src/services/adapters/mock/reports.ts). Every figure is computed from the advisor's data. */
final class ReportService
{
    private const STAGE_LABEL = ['lead' => 'Lead', 'initial_contact' => 'Initial contact', 'needs_analysis' => 'Needs analysis', 'presentation' => 'Presentation', 'follow_up' => 'Follow-up', 'application' => 'Application', 'closed_won' => 'Closed won', 'closed_lost' => 'Closed lost'];

    public function __construct(private readonly AdvisorData $d) {}

    public function overview(int $months): array
    {
        $months = in_array($months, [3, 6, 12], true) ? $months : 6;
        $today = Manila::today();
        $from = Manila::startOfMonth(Manila::addMonths($today, -($months - 1)));
        $to = Manila::endOfMonth($today);
        $inRange = fn (string $iso) => $iso >= $from && $iso <= $to;
        $target = $this->d->monthlyTarget();
        $ape = fn (Policy $p) => Premiums::annual($p->premium_cents, $p->mode);

        $issued = $this->d->policies->filter(fn ($p) => $inRange($p->issue_date->toDateString()) && ! in_array($p->status, ['declined', 'cancelled'], true));
        $live = $this->d->liveInstallments();
        $dueSoFar = $live->filter(fn ($i) => ($iso = $i->due_date->toDateString()) >= $from && $iso <= $today);
        $dueTotal = (int) $dueSoFar->sum('amount_cents');
        $collected = (int) $dueSoFar->sum(fn ($i) => min($i->amount_cents, Premiums::verified($i)));
        $opps = $this->d->opportunities();
        $won = $opps->where('stage', 'closed_won')->count();
        $lost = $opps->where('stage', 'closed_lost')->count();

        $keys = [];
        for ($k = 0; $k < $months; $k++) {
            $keys[] = Manila::monthKey(Manila::addMonths($today, -($months - 1 - $k)));
        }
        $salesByMonth = array_map(fn ($k) => ['month' => Manila::monthLabel($k), 'apeCents' => (int) $issued->filter(fn ($p) => Manila::monthKey($p->issue_date->toDateString()) === $k)->sum($ape), 'targetCents' => $target], $keys);
        $payments = $live->flatMap(fn ($i) => $i->payments);
        $collectionsByMonth = array_map(fn ($k) => [
            'month' => Manila::monthLabel($k),
            'dueCents' => (int) $live->filter(fn ($i) => Manila::monthKey($i->due_date->toDateString()) === $k && $i->due_date->toDateString() <= $today)->sum('amount_cents'),
            'collectedCents' => (int) $payments->filter(fn ($p) => $p->verified_at && Manila::monthKey($p->paid_on->toDateString()) === $k)->sum('amount_cents'),
        ], $keys);

        $byStatus = $this->d->policies->countBy('status')->map(fn ($n, $s) => ['status' => $s, 'label' => PolicyService::LABEL[$s] ?? $s, 'count' => $n])->sortByDesc('count')->values()->all();
        $products = $this->d->policies->filter(fn ($p) => $p->isActive())->groupBy('product_name')
            ->map(fn ($list, $name) => ['name' => $name, 'count' => $list->count(), 'apeCents' => (int) $list->sum($ape)])
            ->sortByDesc('apeCents')->take(5)->values()->all();

        return [
            'range' => ['from' => $from, 'to' => $to],
            'kpis' => [
                'apeIssuedCents' => (int) $issued->sum($ape),
                'newPolicies' => $issued->count(),
                'newClients' => $this->d->clients->filter(fn ($c) => ! $c->archived_at && $c->status !== 'prospect' && $inRange($this->d->clientSince($c)))->count(),
                'collectionRate' => $dueTotal ? (int) round($collected / $dueTotal * 100) : 0,
                'overdueCents' => (int) $live->filter(fn ($i) => Premiums::isOverdue($i, $today))->sum(fn ($i) => Premiums::balance($i)),
                'lapsedPolicies' => $this->d->policies->where('status', 'lapsed')->count(),
                'winRate' => $won + $lost ? (int) round($won / ($won + $lost) * 100) : 0,
                'tasksCompleted' => $this->d->tasks()->filter(fn ($t) => $t->status === 'Completed' && $inRange($t->due_date->toDateString()))->count(),
            ],
            'salesByMonth' => $salesByMonth,
            'collectionsByMonth' => $collectionsByMonth,
            'policiesByStatus' => $byStatus,
            'pipelineByStage' => collect(array_keys(self::STAGE_LABEL))->map(fn ($s) => ['stage' => $s, 'label' => self::STAGE_LABEL[$s], 'count' => $opps->where('stage', $s)->count(), 'valueCents' => (int) $opps->where('stage', $s)->sum('expected_premium_cents')])->all(),
            'topProducts' => $products,
        ];
    }
}
