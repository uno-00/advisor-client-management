<?php

namespace App\Services;

use App\Models\FundPrice;
use App\Models\Installment;
use App\Models\Payment;
use App\Models\Policy;
use App\Models\PolicyFund;
use App\Support\Manila;
use App\Support\Premiums;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

/**
 * Automatic fund value of investment-linked plans whose Regular Premium Allocation Schedule is known
 * (PRULink Assurance Account Plus): what part of each premium is invested depends on the policy year, counted from
 * the issue date.
 *
 *  - Value today = (units on the last Policy Information Report + units bought by the premiums paid since then)
 *    × the latest PRULink Peso Fund price. A premium buys units at the fund's price on the day it was paid:
 *    premium × allocation % of its policy year, split across the funds like the report's fund values.
 *  - Projection: the value today grown at 4%, 8% and 10% a year, adding each future year's allocated premiums.
 *
 * Monthly charges (cost of insurance, policy fee, rider charges) are not on the report, so they are NOT deducted:
 * the figures are higher than the insurer's. The advisor chose this; the page says so.
 */
final class FundProjectionService
{
    /**
     * Regular Premium Allocation Schedules (from each plan's "Important Illustration Notes"):
     * [from policy year, to policy year (null = end of the premium term), % of the premium invested].
     */
    /** Annual Management Charge per PRULink fund (% a year), as listed in the PAA Plus and Elite Protector contracts. */
    public const PRULINK_AMC = [
        'bond' => 1.53, 'pesobond' => 1.53, 'managed' => 1.79, 'proactive' => 2.25, 'growth' => 2.25, 'equity' => 2.25,
        'moneymarket' => 0.50, 'pesoglobalmarketnavigator' => 2.25, 'globalmarketnavigator' => 2.25, 'equityindextracker' => 1.75,
        'globalequitynavigatorphpunhedgedshareclass' => 2.25, 'globalequitynavigator' => 2.25, 'globaltechnavigator' => 2.00,
        'strategicincomephpunhedgedshareclass' => 2.25, 'strategicincome' => 2.25,
    ];

    public const SCHEDULES = [
        // match: regex on the product name; payYears: premium paying term (null = premiums continue).
        ['match' => '/assurance\s*account\s*plus|\bpaa\s*(?:\+|plus\b)/i', 'plan' => 'PRULink Assurance Account Plus', 'payYears' => null,
            'years' => [[1, 1, 0], [2, 3, 50], [4, null, 100]],
            // From the plan's Important Illustration Notes (contract): note 2.a insurance charge (starting rate),
            // 2.b policy fee, 2.c Annual Management Charge per fund (already inside the published unit prices).
            'contract' => [
                'insurancePer1000' => 1.56,
                'policyFeeCents' => 3333,
                'amc' => self::PRULINK_AMC,
            ]],
        // PRULink Elite Series (e.g. "PRULINK ELITE 10", "PRULink Elite Protector 10"): the number is the premium paying term.
        ['match' => '/elite[^0-9]*15\b/i', 'plan' => 'PRULink Elite 15', 'payYears' => 15,
            'years' => [[1, 1, 40], [2, 2, 60], [3, 3, 85], [4, 4, 95], [5, null, 100]]],
        ['match' => '/elite[^0-9]*10\b/i', 'plan' => 'PRULink Elite 10', 'payYears' => 10,
            'years' => [[1, 1, 50], [2, 2, 70], [3, 3, 95], [4, 4, 95], [5, null, 100]],
            // PRULink Elite Protector 10 contract: insurance charge from PhP 10.17 per 1,000 of the sum assured a year;
            // policy fee PhP 33.33 a month while paying premiums, PhP 16.67 after the premium paying period.
            'contract' => [
                'insurancePer1000' => 10.17,
                'policyFeeCents' => 3333,
                'policyFeeAfterTermCents' => 1667,
                'amc' => self::PRULINK_AMC,
            ]],
        ['match' => '/elite[^0-9]*7\b/i', 'plan' => 'PRULink Elite 7', 'payYears' => 7,
            'years' => [[1, 1, 60], [2, 2, 75], [3, 3, 95], [4, 4, 95], [5, null, 100]]],
        ['match' => '/elite[^0-9]*5\b/i', 'plan' => 'PRULink Elite 5', 'payYears' => 5,
            'years' => [[1, 1, 70], [2, 2, 85], [3, 3, 95], [4, 4, 95], [5, null, 100]]],
    ];

    public const RATES = [4, 8, 10];

    public const HORIZONS = [1, 2, 3, 5, 10, 15, 20];

    public function __construct(private readonly FundPriceService $prices) {}

    /** The plan's schedule, matched on the product name ("PRULINK ASSURANCE ACCOUNT PLUS", "PRULink Elite 10"…). */
    public static function scheduleFor(?string $productName): ?array
    {
        foreach (self::SCHEDULES as $schedule) {
            if (preg_match($schedule['match'], (string) $productName)) {
                return $schedule;
            }
        }

        return null;
    }

    /** Policy year of a date: 1 during the first 12 months after issue, 2 in the next 12, … */
    public static function policyYear(string $issueDate, string $date): int
    {
        $months = Carbon::parse($issueDate)->diffInMonths(Carbon::parse($date));

        return max(1, (int) floor($months / 12) + 1);
    }

    public static function allocationPct(array $schedule, int $policyYear): int
    {
        foreach ($schedule['years'] as [$from, $to, $pct]) {
            if ($policyYear >= $from && ($to === null || $policyYear <= $to)) {
                return $pct;
            }
        }

        return 100;
    }

    /** All saved prices of a fund, oldest first. @param Collection<string, Collection<int, FundPrice>> $history */
    private static function priceOn(Collection $history, string $fundKey, string $date): ?float
    {
        $rows = $history->get($fundKey);
        if (! $rows || $rows->isEmpty()) {
            return null;
        }
        // The fund's price on the payment day (or the closest saved day before it, else the first one after it).
        $before = $rows->filter(fn (FundPrice $p) => $p->price_date->toDateString() <= $date)->last();

        return (float) ($before ?? $rows->first())->unit_price;
    }

    /**
     * Fund values for the policy page, or null when the plan's allocation schedule is unknown or there are no funds.
     *
     * @return array{funds: array<string, array>, currentTotalCents: ?int, projection: array}|null
     */
    public function forPolicy(Policy $p): ?array
    {
        $schedule = self::scheduleFor($p->product_name);
        $funds = $p->relationLoaded('funds') ? $p->funds : $p->funds()->get();
        if (! $schedule || $funds->isEmpty()) {
            return null;
        }
        $today = Manila::today();
        $latest = $this->prices->latestByFund();
        $history = FundPrice::query()->orderBy('price_date')->get()->groupBy('fund_key');

        // Fund split = the report's fund values.
        $reportTotal = max(1, (int) $funds->sum('fund_value_cents'));
        $weights = $funds->mapWithKeys(fn (PolicyFund $f) => [$f->id => $f->fund_value_cents / $reportTotal]);

        // Premiums paid after the report, each with its policy year's allocation.
        $anchor = $p->values_as_of?->toDateString() ?? $funds->max(fn ($f) => $f->price_date?->toDateString());
        $installments = $p->relationLoaded('installments') ? $p->installments : $p->installments()->with('payments')->get();
        $paid = $anchor === null ? collect() : $installments->flatMap(fn (Installment $i) => $i->payments->map(fn (Payment $pay) => [$i, $pay]))
            ->filter(fn ($x) => $x[1]->paid_on->toDateString() > $anchor)->values();

        $rows = [];
        $total = 0;
        $allPriced = true;
        foreach ($funds as $f) {
            $price = FundPriceService::findPrice($f->fund_name, $latest);
            $units = (float) ($f->unit_balance ?? 0);
            $added = 0.0;
            if ($price) {
                foreach ($paid as [$inst, $pay]) {
                    $year = self::policyYear($p->issue_date->toDateString(), $inst->due_date->toDateString());
                    $invested = $pay->amount_cents / 100 * self::allocationPct($schedule, $year) / 100 * $weights[$f->id];
                    $unitPrice = self::priceOn($history, $price->fund_key, $pay->paid_on->toDateString());
                    if ($invested > 0 && $unitPrice) {
                        $added += $invested / $unitPrice;
                    }
                }
            }
            $row = ['addedUnits' => round($added, 4), 'weightPct' => round($weights[$f->id] * 100, 2)];
            if ($price && $f->unit_balance !== null) {
                $value = (int) round(($units + $added) * (float) $price->unit_price * 100);
                $total += $value;
                $row += [
                    'latestUnitPrice' => (float) $price->unit_price,
                    'latestPriceDate' => $price->price_date->toDateString(),
                    'dailyChangePct' => $price->daily_change_pct !== null ? (float) $price->daily_change_pct : null,
                    'currentUnits' => round($units + $added, 4),
                    'currentValueCents' => $value,
                ];
            } else {
                $allPriced = false;
            }
            $rows[(string) $f->id] = $row;
        }
        // Monthly charges since the report, taken from each fund like the premiums are split.
        $charges = $this->monthlyCharges($p, $schedule);
        $sinceReport = $anchor && $charges['monthlyCents'] > 0 ? (int) round($charges['monthlyCents'] * Carbon::parse($anchor)->diffInDays(Carbon::parse($today)) / self::DAYS_PER_MONTH) : 0;
        if ($sinceReport > 0) {
            $total = 0;
            foreach ($funds as $f) {
                $key = (string) $f->id;
                if (isset($rows[$key]['currentValueCents'])) {
                    $rows[$key]['currentValueCents'] = max(0, $rows[$key]['currentValueCents'] - (int) round($sinceReport * $weights[$f->id]));
                    $total += $rows[$key]['currentValueCents'];
                }
            }
        }
        $currentTotal = $allPriced ? $total : null;
        $charges['sinceReportCents'] = $sinceReport;

        return [
            'funds' => $rows,
            'currentTotalCents' => $currentTotal,
            'projection' => $this->projection($p, $schedule, $currentTotal ?? (int) $funds->sum('fund_value_cents'), $today, $paid->count(), $weights, $funds, $charges),
        ];
    }

    /** Average days in a month, to turn charges per month into charges over a number of days. */
    private const DAYS_PER_MONTH = 30.4375;

    /**
     * Monthly charges (cost of insurance, policy fee, rider charges) to deduct, the advisor's "Option 3 + 4":
     *  - from the client's own reports when two reports of this policy, at least 4 weeks apart, are on file:
     *    charges = old units at the new prices + premiums invested between the two paid-to dates - new fund value;
     *  - otherwise the estimate for the plan set in Settings (% of the annual premium a year, or pesos a month);
     *  - otherwise none.
     *
     * @return array{monthlyCents: int, source: string, from?: string, to?: string}
     */
    public function monthlyCharges(Policy $p, array $schedule): array
    {
        $fromReports = $this->chargesFromReports($p, $schedule);
        if ($fromReports !== null) {
            return $fromReports;
        }
        // From the plan's contract: insurance charge on the sum assured + policy fee (rider charges are not listed).
        if (isset($schedule['contract'])) {
            $c = $schedule['contract'];
            $insurance = $p->sum_assured_cents ? (int) round($p->sum_assured_cents / 100 / 1000 * $c['insurancePer1000'] / 12 * 100) : 0;
            $afterTerm = $schedule['payYears'] !== null && isset($c['policyFeeAfterTermCents'])
                && self::policyYear($p->issue_date->toDateString(), Manila::today()) > $schedule['payYears'];
            $fee = $afterTerm ? $c['policyFeeAfterTermCents'] : $c['policyFeeCents'];

            return array_filter([
                'monthlyCents' => $insurance + $fee,
                'source' => 'contract',
                'insuranceCents' => $insurance,
                'policyFeeCents' => $fee,
                'insurancePer1000' => $c['insurancePer1000'],
                'sumAssuredMissing' => ! $p->sum_assured_cents,
                // After the premium paying period the policy fee is lower (Elite Protector 10: PhP 16.67).
                'afterTermPolicyFeeCents' => $c['policyFeeAfterTermCents'] ?? null,
                'afterTermMonthlyCents' => isset($c['policyFeeAfterTermCents']) ? $insurance + $c['policyFeeAfterTermCents'] : null,
            ], fn ($v) => $v !== null);
        }
        $setting = (array) (($p->user?->settingsOrDefault()->plan_charges ?? [])[$schedule['plan']] ?? []);
        $type = $setting['type'] ?? 'none';
        $value = (float) ($setting['value'] ?? 0);
        if ($type === 'pct_premium' && $value > 0) {
            return ['monthlyCents' => (int) round(Premiums::annual($p->premium_cents, $p->mode) * $value / 100 / 12), 'source' => 'plan'];
        }
        if ($type === 'monthly_amount' && $value > 0) {
            return ['monthlyCents' => (int) round($value), 'source' => 'plan'];
        }

        return ['monthlyCents' => 0, 'source' => 'none'];
    }

    private function chargesFromReports(Policy $p, array $schedule): ?array
    {
        $snaps = $p->fundSnapshots()->get()->sortBy(fn ($s) => $s->as_of->toDateString())->values();
        if ($snaps->count() < 2) {
            return null;
        }
        $new = $snaps->last();
        $old = $snaps->reverse()->first(fn ($s) => $s->as_of->diffInDays($new->as_of) >= 28);
        if (! $old || ! $old->paid_to_date || ! $new->paid_to_date) {
            return null;
        }
        // Value of the old units at the new report's prices.
        $newByKey = collect($new->funds)->keyBy(fn ($f) => FundPriceService::key($f['name']));
        $oldAtNewPrices = 0.0;
        foreach ($old->funds as $f) {
            $match = $newByKey->get(FundPriceService::key($f['name']));
            if ($match === null || $f['units'] === null || empty($match['unitPrice'])) {
                return null;
            }
            $oldAtNewPrices += $f['units'] * $match['unitPrice'];
        }
        // Premiums paid between the two reports (one per billing period between the paid-to dates), as invested.
        $issue = $p->issue_date->toDateString();
        $step = Premiums::MODE_MONTHS[$p->mode] ?? 1;
        $invested = 0.0;
        $due = $old->paid_to_date->toDateString();
        for ($i = 0; $p->mode !== 'single' && $due < $new->paid_to_date->toDateString() && $i < 600; $i++) {
            $invested += $p->premium_cents / 100 * self::allocationPct($schedule, self::policyYear($issue, $due)) / 100;
            $due = Manila::addMonths($due, $step);
        }
        $months = $old->as_of->diffInDays($new->as_of) / self::DAYS_PER_MONTH;
        $monthly = ($oldAtNewPrices + $invested - $new->total_value_cents / 100) / $months;

        return [
            'monthlyCents' => (int) round(max(0, $monthly) * 100),
            'source' => 'reports',
            'from' => $old->as_of->toDateString(),
            'to' => $new->as_of->toDateString(),
        ];
    }

    private function projection(Policy $p, array $schedule, int $startCents, string $today, int $paymentsCounted, Collection $weights, Collection $funds, array $charges): array
    {
        $issue = $p->issue_date->toDateString();
        $paying = $p->isActive() && $p->premium_status === 'premium_paying' && $p->mode !== 'single';
        $annualPremium = $paying ? Premiums::annual($p->premium_cents, $p->mode) : 0;
        $birth = $p->insured_relationship === 'self' ? $p->client?->birth_date?->toDateString() : $p->insured_birth_date?->toDateString();

        // Annual Management Charge of the funds, weighted like the fund split (contract note 2.c).
        $amcTable = $schedule['contract']['amc'] ?? null;
        $amc = 0.0;
        $amcMissing = [];
        if ($amcTable) {
            foreach ($funds as $f) {
                $rate = $amcTable[FundPriceService::key($f->fund_name)] ?? null;
                $rate === null ? $amcMissing[] = $f->fund_name : $amc += $rate * $weights[$f->id];
            }
        }
        $values = array_fill_keys(self::RATES, $startCents / 100);
        $premiums = 0;
        $rows = [];
        for ($k = 1; $k <= max(self::HORIZONS); $k++) {
            $yearStart = Carbon::parse($today)->addYearsNoOverflow($k - 1)->toDateString();
            $pct = self::allocationPct($schedule, self::policyYear($issue, $yearStart));
            $payingThisYear = $schedule['payYears'] === null || self::policyYear($issue, $yearStart) <= $schedule['payYears'];
            $yearPremium = $payingThisYear ? $annualPremium : 0;
            $invested = $yearPremium / 100 * $pct / 100;
            $premiums += $yearPremium;
            $monthly = ! $payingThisYear && isset($charges['afterTermMonthlyCents']) ? $charges['afterTermMonthlyCents'] : $charges['monthlyCents'];
            $yearCharges = $monthly * 12 / 100;
            foreach (self::RATES as $r) {
                $net = ($r - $amc) / 100;
                // Premiums are invested, and charges taken, through the year: on average half a year of growth.
                $values[$r] = max(0, $values[$r] * (1 + $net) + ($invested - $yearCharges) * (1 + $net / 2));
            }
            if (in_array($k, self::HORIZONS, true)) {
                $date = Carbon::parse($today)->addYearsNoOverflow($k)->toDateString();
                $rows[] = [
                    'yearsFromNow' => $k,
                    'date' => $date,
                    'policyYear' => self::policyYear($issue, $date),
                    'age' => $birth ? Manila::ageOn($birth, $date) : null,
                    'premiumsPaidCents' => $premiums,
                    'values' => array_map(fn ($v) => (int) round($v * 100), $values),
                ];
            }
        }

        return [
            'plan' => $schedule['plan'],
            'payYears' => $schedule['payYears'],
            'schedule' => array_map(fn ($s) => ['fromYear' => $s[0], 'toYear' => $s[1], 'pct' => $s[2]], $schedule['years']),
            'policyYear' => self::policyYear($issue, $today),
            'allocationPct' => self::allocationPct($schedule, self::policyYear($issue, $today)),
            'paymentsSinceReport' => $paymentsCounted,
            'fundSplit' => $funds->map(fn (PolicyFund $f) => ['fundName' => $f->fund_name, 'pct' => round($weights[$f->id] * 100, 2)])->values()->all(),
            'annualPremiumCents' => $annualPremium,
            'startValueCents' => $startCents,
            'charges' => $charges,
            'amcPct' => $amcTable ? round($amc, 2) : null,
            'amcMissing' => $amcMissing,
            'rates' => self::RATES,
            'rows' => $rows,
        ];
    }
}
