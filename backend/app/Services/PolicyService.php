<?php

namespace App\Services;

use App\Exceptions\BusinessRuleException;
use App\Models\Client;
use App\Models\Document;
use App\Models\Installment;
use App\Models\Policy;
use App\Models\PolicyEvent;
use App\Models\User;
use App\Support\Errors;
use App\Support\Manila;
use App\Support\Premiums;
use App\Support\StoredFiles;
use App\Support\Uploads;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Policies (port of src/services/adapters/mock/policies.ts): unique numbers (BR-POL-02), allowed status transitions
 * with reasons (BR-POL-03), beneficiaries totalling 100% (BR-POL-07), advisor-confirmed lapse only (BR-SAFE-01).
 */
final class PolicyService
{
    public const TRANSITIONS = [
        'pending' => ['in_force', 'declined', 'cancelled'],
        'in_force' => ['lapsed', 'surrendered', 'matured', 'cancelled'],
        'reinstated' => ['lapsed', 'surrendered', 'matured', 'cancelled'],
        'lapsed' => ['reinstated', 'cancelled'],
        'surrendered' => [], 'matured' => [], 'cancelled' => [], 'declined' => [],
    ];

    public const REASON_REQUIRED = ['lapsed', 'surrendered', 'cancelled'];

    public const LABEL = ['pending' => 'Pending', 'in_force' => 'In force', 'lapsed' => 'Lapsed', 'reinstated' => 'Reinstated', 'surrendered' => 'Surrendered', 'matured' => 'Matured', 'cancelled' => 'Cancelled', 'declined' => 'Declined'];

    public const PRODUCT_TYPES = ['life', 'health', 'investment_linked', 'education', 'other'];

    public const METHODS = ['credit_card', 'auto_debit', 'bank_transfer', 'over_the_counter', 'gcash', 'token_payment', 'other'];

    public const PREMIUM_STATUSES = ['premium_paying', 'fully_paid', 'premium_holiday', 'waived'];

    public const CURRENCIES = ['PHP', 'USD'];

    public const MAX_BENEFICIARIES = 10;

    public const MAX_RIDERS = 15;

    public const MAX_FUNDS = 10;

    public const RELATIONSHIPS = ['spouse', 'child', 'parent', 'sibling', 'other'];

    private const MAX_PREMIUM = 10_000_000_00;

    private const MAX_SUM_ASSURED = 1_000_000_000_00;

    public function __construct(private readonly User $user) {}

    public function find(int|string $id): Policy
    {
        return Policy::ownedBy($this->user)->find($id) ?? throw (new ModelNotFoundException)->setModel(Policy::class);
    }

    public static function isTerminal(string $status): bool
    {
        return (self::TRANSITIONS[$status] ?? []) === [];
    }

    private function event(Policy $p, string $kind, string $message, ?string $reason = null, ?string $from = null, ?string $to = null): void
    {
        $p->events()->create(['user_id' => $this->user->id, 'kind' => $kind, 'message' => mb_substr($message, 0, 255), 'reason' => $reason, 'from_status' => $from, 'to_status' => $to]);
    }

    // ------------------------------------------------------------------ reads

    public function row(Policy $p, ?string $today = null): array
    {
        $today ??= Manila::today();
        $active = $p->isActive();
        $next = $active ? $p->installments->filter(fn (Installment $i) => ! $i->waived && Premiums::balance($i) > 0)->map(fn ($i) => $i->due_date->toDateString())->sort()->first() : null;

        return array_filter([
            'id' => (string) $p->id,
            'policyNumber' => $p->policy_number,
            'ownerId' => (string) $p->client_id,
            'ownerName' => ClientService::fullName($p->client),
            'productName' => $p->product_name,
            'productType' => $p->product_type,
            'status' => $p->status,
            'mode' => $p->mode,
            'paymentMethod' => $p->payment_method,
            'premiumCents' => $p->premium_cents,
            'annualPremiumCents' => Premiums::annual($p->premium_cents, $p->mode),
            'issueDate' => $p->issue_date->toDateString(),
            'nextDueDate' => $next,
            'overdueCount' => $active ? $p->installments->filter(fn ($i) => Premiums::isOverdue($i, $today))->count() : 0,
        ], fn ($v) => $v !== null);
    }

    public function filteredRows(array $q): array
    {
        self::topUpSchedules($this->user);
        $text = mb_strtolower(trim((string) ($q['q'] ?? '')));
        $status = $q['status'] ?? 'all';
        $type = $q['productType'] ?? 'all';
        $mode = $q['mode'] ?? 'all';
        $owner = $q['ownerId'] ?? null;
        $overdueOnly = filter_var($q['overdueOnly'] ?? false, FILTER_VALIDATE_BOOLEAN);
        $today = Manila::today();

        $rows = Policy::ownedBy($this->user)->with(['client', 'installments.payments'])->get()
            ->filter(fn (Policy $p) => ! $owner || (string) $p->client_id === (string) $owner)
            ->filter(fn (Policy $p) => ! $status || $status === 'all' || $p->status === $status)
            ->filter(fn (Policy $p) => ! $type || $type === 'all' || $p->product_type === $type)
            ->filter(fn (Policy $p) => ! $mode || $mode === 'all' || $p->mode === $mode)
            ->map(fn (Policy $p) => $this->row($p, $today))
            ->filter(fn ($r) => $text === '' || str_contains(mb_strtolower("{$r['policyNumber']} {$r['productName']} {$r['ownerName']}"), $text))
            ->filter(fn ($r) => ! $overdueOnly || $r['overdueCount'] > 0)
            ->values()->all();

        $cmp = match ($q['sort'] ?? 'issueDate') {
            'policyNumber' => fn ($a, $b) => strcmp($a['policyNumber'], $b['policyNumber']),
            'owner' => fn ($a, $b) => strcmp($a['ownerName'], $b['ownerName']),
            'product' => fn ($a, $b) => strcmp($a['productName'], $b['productName']),
            'status' => fn ($a, $b) => strcmp($a['status'], $b['status']),
            'premium' => fn ($a, $b) => $a['annualPremiumCents'] <=> $b['annualPremiumCents'],
            'nextDue' => fn ($a, $b) => strcmp($a['nextDueDate'] ?? '9999', $b['nextDueDate'] ?? '9999'),
            default => fn ($a, $b) => strcmp($a['issueDate'], $b['issueDate']),
        };
        $dir = ($q['dir'] ?? 'desc') === 'desc' ? -1 : 1;
        usort($rows, fn ($a, $b) => ($cmp($a, $b) * $dir) ?: strcmp($a['policyNumber'], $b['policyNumber']));

        return $rows;
    }

    public static function presentInstallmentRow(Installment $i, string $today): array
    {
        return [
            'id' => (string) $i->id,
            'installmentNo' => $i->installment_no,
            'dueDate' => $i->due_date->toDateString(),
            'amountCents' => $i->amount_cents,
            'paidCents' => Premiums::paid($i),
            'balanceCents' => Premiums::balance($i),
            'status' => Premiums::status($i, $today),
            'overdue' => Premiums::isOverdue($i, $today),
            'daysOverdue' => Premiums::daysOverdue($i, $today),
        ];
    }

    public function detail(Policy $p): array
    {
        self::generateInstallments($p); // keep the rolling premium schedule current
        $p->load(['client', 'beneficiaries', 'riders', 'funds', 'documents', 'events', 'installments.payments']);
        $today = Manila::today();
        $owner = $p->client;
        $active = $p->isActive();
        $insts = $p->installments->sortByDesc(fn ($i) => $i->due_date->toDateString())->values();
        $occ = $active ? Manila::nextOccurrence($p->issue_date->toDateString()) : null;
        // Plans with a known allocation schedule (PRULink Assurance Account Plus) add the units bought by premiums paid
        // since the report and get a projection; other plans: the report's units × the latest price.
        $computed = $p->funds->isNotEmpty() ? app(FundProjectionService::class)->forPolicy($p) : null;
        $prices = $p->funds->isNotEmpty() && ! $computed ? app(FundPriceService::class)->latestByFund() : collect();
        $funds = $p->funds->map(fn ($f) => array_filter(array_merge(
            ['id' => (string) $f->id, 'fundName' => $f->fund_name, 'unitBalance' => $f->unit_balance !== null ? (float) $f->unit_balance : null, 'unitPrice' => $f->unit_price !== null ? (float) $f->unit_price : null, 'priceDate' => $f->price_date?->toDateString(), 'fundValueCents' => $f->fund_value_cents],
            $computed ? ($computed['funds'][(string) $f->id] ?? []) : (FundPriceService::currentValue($f, $prices) ?? []),
        ), fn ($v) => $v !== null))->values();
        // Only when every fund has a current price; a partial total would look smaller than it is.
        $currentTotal = $computed ? $computed['currentTotalCents']
            : ($funds->isNotEmpty() && $funds->every(fn ($f) => isset($f['currentValueCents'])) ? (int) $funds->sum('currentValueCents') : null);
        $funds = $funds->all();

        return array_merge($this->row($p, $today), [
            'insured' => array_filter(['name' => $p->insured_name, 'relationship' => $p->insured_relationship, 'birthDate' => $p->insured_birth_date?->toDateString()], fn ($v) => $v !== null),
            'sumAssuredCents' => $p->sum_assured_cents,
            'beneficiaries' => $p->beneficiaries->map(fn ($b) => array_filter(['id' => (string) $b->id, 'name' => $b->name, 'relationship' => $b->relationship, 'birthDate' => $b->birth_date?->toDateString(), 'percent' => $b->percent, 'designation' => $b->designation, 'irrevocable' => $b->irrevocable], fn ($v) => $v !== null))->values()->all(),
            'planCode' => $p->plan_code,
            'effectiveDate' => $p->effective_date?->toDateString(),
            'branchName' => $p->branch_name,
            'currency' => $p->currency,
            'premiumStatus' => $p->premium_status,
            'nonForfeitureStatus' => $p->non_forfeiture_status,
            'dividendOption' => $p->dividend_option,
            'accumulatedDividendCents' => $p->accumulated_dividend_cents,
            'netCashValueCents' => $p->net_cash_value_cents,
            'paidToDate' => $p->paid_to_date?->toDateString(),
            'singlePremiumCents' => $p->single_premium_cents,
            'valuesAsOf' => $p->values_as_of?->toDateString(),
            'riders' => $p->riders->map(fn ($r) => array_filter(['id' => (string) $r->id, 'code' => $r->code, 'description' => $r->description, 'sumAssuredCents' => $r->sum_assured_cents, 'contractStatus' => $r->contract_status, 'premiumStatus' => $r->premium_status], fn ($v) => $v !== null))->values()->all(),
            // The report's values, plus the value at today's PRULink Peso Fund price (units × latest price).
            'funds' => $funds,
            'fundValueCents' => (int) $p->funds->sum('fund_value_cents'),
            'currentFundValueCents' => $currentTotal,
            'fundProjection' => $computed['projection'] ?? null,
            'documents' => $p->documents->sortByDesc('id')->map(fn (Document $d) => ClientService::presentDocument($d))->values()->all(),
            'history' => $p->events->sortByDesc('id')->map(fn (PolicyEvent $e) => array_filter(['id' => (string) $e->id, 'at' => $e->created_at?->toIso8601String(), 'kind' => $e->kind, 'message' => $e->message, 'reason' => $e->reason], fn ($v) => $v !== null))->values()->all(),
            'ownerStatus' => $owner->status,
            'ownerPhone' => $owner->phone ?? '',
            'ownerEmail' => $owner->email ?? '',
            'nextAnniversary' => $occ && $occ['count'] >= 1 ? $occ['date'] : null,
            'yearsSinceIssue' => max(0, (int) floor(-Manila::daysFromToday($p->issue_date->toDateString()) / 365.25)),
            'overdueCents' => $active ? (int) $insts->filter(fn ($i) => Premiums::isOverdue($i, $today))->sum(fn ($i) => Premiums::balance($i)) : 0,
            'installments' => $insts->take(12)->map(fn ($i) => self::presentInstallmentRow($i, $today))->values()->all(),
            'allowedStatuses' => self::TRANSITIONS[$p->status] ?? [],
            'editable' => ! self::isTerminal($p->status),
        ]);
    }

    /** @return array<int, array{id: string, name: string, status: string}> */
    public function owners(): array
    {
        return Client::ownedBy($this->user)->whereNull('archived_at')->where('status', '!=', 'prospect')->get()
            ->map(fn (Client $c) => ['id' => (string) $c->id, 'name' => ClientService::fullName($c), 'status' => $c->status])
            ->sortBy('name', SORT_NATURAL | SORT_FLAG_CASE)->values()->all();
    }

    // ------------------------------------------------------------------ writes

    private function validate(array $in, ?int $selfId = null): ?Client
    {
        $e = new Errors;
        $owner = isset($in['ownerId']) ? Client::ownedBy($this->user)->find($in['ownerId']) : null;
        if (! $owner || $owner->archived_at) {
            $e->add('ownerId', 'Choose an existing client as the policy owner.');
        } elseif ($owner->status === 'prospect') {
            $e->add('ownerId', 'Convert this prospect to a client before registering a policy.');
        }

        $number = mb_strtoupper(trim((string) ($in['policyNumber'] ?? '')));
        if (! preg_match('/^[A-Z0-9][A-Z0-9-]{3,19}$/', $number)) {
            $e->add('policyNumber', 'Use 4–20 letters, numbers or hyphens.');
        } else {
            $clash = Policy::ownedBy($this->user)->with('client')->whereRaw('UPPER(policy_number) = ?', [$number])->when($selfId, fn ($q) => $q->whereKeyNot($selfId))->first();
            if ($clash) {
                $e->add('policyNumber', "Policy number {$number} is already registered (".ClientService::fullName($clash->client).').');
            }
        }

        $product = trim((string) ($in['productName'] ?? ''));
        if (mb_strlen($product) < 2 || mb_strlen($product) > 80) {
            $e->add('productName', 'Enter the product name (2–80 characters).');
        }
        if (! in_array($in['productType'] ?? '', self::PRODUCT_TYPES, true)) {
            $e->add('productType', 'Choose a product type.');
        }
        if (! array_key_exists($in['mode'] ?? '', Premiums::MODE_MONTHS)) {
            $e->add('mode', 'Choose the billing frequency.');
        }
        if (! in_array($in['paymentMethod'] ?? '', self::METHODS, true)) {
            $e->add('paymentMethod', 'Choose a payment method.');
        }

        $issue = (string) ($in['issueDate'] ?? '');
        if (! Manila::isValidDate($issue)) {
            $e->add('issueDate', 'Enter a valid issue date.');
        } elseif ($issue < '1990-01-01') {
            $e->add('issueDate', 'Issue date looks wrong.');
        } elseif (Manila::daysFromToday($issue) > 90) {
            $e->add('issueDate', 'Issue date cannot be more than 90 days ahead.');
        }

        $premium = $in['premiumCents'] ?? null;
        if (! is_int($premium) || $premium < 100_00) {
            $e->add('premiumCents', 'Premium must be at least ₱100.');
        } elseif ($premium > self::MAX_PREMIUM) {
            $e->add('premiumCents', 'Premium looks too large — check the amount.');
        }
        $sa = $in['sumAssuredCents'] ?? null;
        if ($sa !== null && (! is_int($sa) || $sa < 0 || $sa > self::MAX_SUM_ASSURED)) {
            $e->add('sumAssuredCents', 'Enter a valid sum assured.');
        }

        $insured = (array) ($in['insured'] ?? []);
        $iname = trim((string) ($insured['name'] ?? ''));
        if (mb_strlen($iname) < 2 || mb_strlen($iname) > 80) {
            $e->add('insured.name', 'Enter the insured person’s full name.');
        }
        if (! in_array($insured['relationship'] ?? 'self', ['self', ...self::RELATIONSHIPS], true)) {
            $e->add('insured.relationship', 'Choose a relationship.');
        }
        $ib = $insured['birthDate'] ?? '';
        if ($ib && (! Manila::isValidDate($ib) || Manila::daysFromToday($ib) >= 0)) {
            $e->add('insured.birthDate', 'Birth date must be a valid date in the past.');
        }

        $bens = array_values((array) ($in['beneficiaries'] ?? []));
        if (count($bens) > self::MAX_BENEFICIARIES) {
            $e->add('beneficiaries', 'At most '.self::MAX_BENEFICIARIES.' beneficiaries.');
        }
        $totals = ['primary' => 0, 'secondary' => 0];
        foreach ($bens as $i => $b) {
            if (mb_strlen(trim((string) ($b['name'] ?? ''))) < 2) {
                $e->add("beneficiaries.{$i}.name", 'Enter the full name.');
            }
            $pc = $b['percent'] ?? null;
            if (! is_numeric($pc) || $pc < 1 || $pc > 100) {
                $e->add("beneficiaries.{$i}.percent", 'Share must be between 1 and 100%.');
            }
            if (! in_array($b['relationship'] ?? '', self::RELATIONSHIPS, true)) {
                $e->add("beneficiaries.{$i}.relationship", 'Choose a relationship.');
            }
            $designation = $b['designation'] ?? 'primary';
            if (! in_array($designation, ['primary', 'secondary'], true)) {
                $e->add("beneficiaries.{$i}.designation", 'Choose primary or secondary.');
                $designation = 'primary';
            }
            $bb = $b['birthDate'] ?? '';
            if ($bb && (! Manila::isValidDate($bb) || Manila::daysFromToday($bb) > 0)) {
                $e->add("beneficiaries.{$i}.birthDate", 'Birth date must be a valid date, not in the future.');
            }
            $totals[$designation] += is_numeric($pc) ? $pc : 0;
        }
        // BR-POL-07: primary shares total exactly 100%; secondary (contingent) shares, when any, also total 100%.
        $hasSecondary = collect($bens)->contains(fn ($b) => ($b['designation'] ?? 'primary') === 'secondary');
        $hasPrimary = collect($bens)->contains(fn ($b) => ($b['designation'] ?? 'primary') === 'primary');
        if ($bens && ! $hasPrimary) {
            $e->add('beneficiaries', 'Add at least one primary beneficiary.');
        } elseif ($bens && $totals['primary'] != 100) {
            $e->add('beneficiaries', $hasSecondary ? "Primary beneficiary shares total {$totals['primary']}%. They must total exactly 100%." : "Beneficiary shares total {$totals['primary']}%. They must total exactly 100%.");
        } elseif ($hasSecondary && $totals['secondary'] != 100) {
            $e->add('beneficiaries', "Secondary beneficiary shares total {$totals['secondary']}%. They must total exactly 100%.");
        }

        $this->validateReportFields($e, $in);
        $e->throwIfAny();

        return $owner;
    }

    private function apply(Policy $p, array $in): void
    {
        $p->fill([
            'client_id' => (int) $in['ownerId'],
            'policy_number' => mb_strtoupper(trim($in['policyNumber'])),
            'product_name' => trim($in['productName']),
            'product_type' => $in['productType'],
            'issue_date' => $in['issueDate'],
            'premium_cents' => $in['premiumCents'],
            'mode' => $in['mode'],
            'payment_method' => $in['paymentMethod'],
            'sum_assured_cents' => ($in['sumAssuredCents'] ?? null) ?: null,
            'insured_name' => trim($in['insured']['name']),
            'insured_relationship' => $in['insured']['relationship'] ?? 'self',
            'insured_birth_date' => ($in['insured']['birthDate'] ?? null) ?: null,
            'plan_code' => mb_strtoupper(trim((string) ($in['planCode'] ?? ''))) ?: null,
            'effective_date' => ($in['effectiveDate'] ?? null) ?: null,
            'branch_name' => trim((string) ($in['branchName'] ?? '')) ?: null,
            'currency' => $in['currency'] ?? 'PHP',
            'premium_status' => $in['premiumStatus'] ?? 'premium_paying',
            'non_forfeiture_status' => trim((string) ($in['nonForfeitureStatus'] ?? '')) ?: null,
            'dividend_option' => trim((string) ($in['dividendOption'] ?? '')) ?: null,
            'accumulated_dividend_cents' => $in['accumulatedDividendCents'] ?? null,
            'net_cash_value_cents' => $in['netCashValueCents'] ?? null,
            'paid_to_date' => ($in['paidToDate'] ?? null) ?: null,
            'single_premium_cents' => $in['singlePremiumCents'] ?? null,
            'values_as_of' => ($in['valuesAsOf'] ?? null) ?: null,
        ]);
    }

    /** Fields copied from the insurer's Policy Information Report. All optional. */
    private function validateReportFields(Errors $e, array $in): void
    {
        $money = function (string $key, string $label) use ($e, $in) {
            $v = $in[$key] ?? null;
            if ($v !== null && (! is_int($v) || $v < 0 || $v > self::MAX_SUM_ASSURED)) {
                $e->add($key, "Enter a valid {$label}.");
            }
        };
        $money('accumulatedDividendCents', 'accumulated dividend');
        $money('netCashValueCents', 'net cash value');
        $money('singlePremiumCents', 'single premium');
        foreach (['effectiveDate' => 'effective date', 'paidToDate' => 'paid-to date', 'valuesAsOf' => 'as-of date'] as $k => $label) {
            $d = $in[$k] ?? null;
            if ($d && (! Manila::isValidDate($d) || $d < '1990-01-01')) {
                $e->add($k, "Enter a valid {$label}.");
            }
        }
        if (! empty($in['valuesAsOf']) && Manila::isValidDate($in['valuesAsOf']) && Manila::daysFromToday($in['valuesAsOf']) > 0) {
            $e->add('valuesAsOf', 'The as-of date cannot be in the future.');
        }
        foreach (['planCode' => 12, 'branchName' => 100, 'nonForfeitureStatus' => 40, 'dividendOption' => 40] as $k => $max) {
            if (mb_strlen((string) ($in[$k] ?? '')) > $max) {
                $e->add($k, "Keep it under {$max} characters.");
            }
        }
        if (! in_array($in['currency'] ?? 'PHP', self::CURRENCIES, true)) {
            $e->add('currency', 'Choose PHP or USD.');
        }
        if (! in_array($in['premiumStatus'] ?? 'premium_paying', self::PREMIUM_STATUSES, true)) {
            $e->add('premiumStatus', 'Choose a premium status.');
        }

        $riders = array_values((array) ($in['riders'] ?? []));
        if (count($riders) > self::MAX_RIDERS) {
            $e->add('riders', 'At most '.self::MAX_RIDERS.' riders.');
        }
        foreach ($riders as $i => $r) {
            $desc = trim((string) ($r['description'] ?? ''));
            if (mb_strlen($desc) < 2 || mb_strlen($desc) > 80) {
                $e->add("riders.{$i}.description", 'Enter the rider description (2–80 characters).');
            }
            if (mb_strlen((string) ($r['code'] ?? '')) > 12) {
                $e->add("riders.{$i}.code", 'Keep the code under 12 characters.');
            }
            $sa = $r['sumAssuredCents'] ?? null;
            if ($sa !== null && (! is_int($sa) || $sa < 0 || $sa > self::MAX_SUM_ASSURED)) {
                $e->add("riders.{$i}.sumAssuredCents", 'Enter a valid sum assured.');
            }
            if (! array_key_exists($r['contractStatus'] ?? 'in_force', self::TRANSITIONS)) {
                $e->add("riders.{$i}.contractStatus", 'Choose a contract status.');
            }
            if (! in_array($r['premiumStatus'] ?? 'premium_paying', self::PREMIUM_STATUSES, true)) {
                $e->add("riders.{$i}.premiumStatus", 'Choose a premium status.');
            }
        }

        $funds = array_values((array) ($in['funds'] ?? []));
        if (count($funds) > self::MAX_FUNDS) {
            $e->add('funds', 'At most '.self::MAX_FUNDS.' funds.');
        }
        foreach ($funds as $i => $f) {
            $name = trim((string) ($f['fundName'] ?? ''));
            if (mb_strlen($name) < 2 || mb_strlen($name) > 80) {
                $e->add("funds.{$i}.fundName", 'Enter the fund name (2–80 characters).');
            }
            foreach (['unitBalance' => 'units', 'unitPrice' => 'unit price'] as $k => $label) {
                $v = $f[$k] ?? null;
                if ($v !== null && (! is_numeric($v) || $v < 0 || $v > 999_999_999)) {
                    $e->add("funds.{$i}.{$k}", "Enter valid {$label}.");
                }
            }
            $value = $f['fundValueCents'] ?? null;
            if ($value !== null && (! is_int($value) || $value < 0 || $value > self::MAX_SUM_ASSURED)) {
                $e->add("funds.{$i}.fundValueCents", 'Enter a valid fund value.');
            } elseif ($value === null && (! is_numeric($f['unitBalance'] ?? null) || ! is_numeric($f['unitPrice'] ?? null))) {
                $e->add("funds.{$i}.fundValueCents", 'Enter the fund value, or the units and unit price.');
            }
            $pd = $f['priceDate'] ?? null;
            if ($pd && (! Manila::isValidDate($pd) || Manila::daysFromToday($pd) > 0)) {
                $e->add("funds.{$i}.priceDate", 'Enter a valid price date, not in the future.');
            }
        }
    }

    /** Keeps the fund details of this report (one per "as of" date), to work out the monthly charges between two reports. */
    private function snapshotFunds(Policy $p): void
    {
        $funds = $p->funds()->get();
        if (! $p->values_as_of || $funds->isEmpty()) {
            return;
        }
        $snap = $p->fundSnapshots()->whereDate('as_of', $p->values_as_of->toDateString())->first() ?? $p->fundSnapshots()->make(['as_of' => $p->values_as_of->toDateString()]);
        $snap->fill([
            'paid_to_date' => $p->paid_to_date?->toDateString(),
            'total_value_cents' => (int) $funds->sum('fund_value_cents'),
            'funds' => $funds->map(fn ($f) => ['name' => $f->fund_name, 'units' => $f->unit_balance !== null ? (float) $f->unit_balance : null, 'unitPrice' => $f->unit_price !== null ? (float) $f->unit_price : null, 'valueCents' => $f->fund_value_cents])->values()->all(),
        ])->save();
    }

    private function syncRidersAndFunds(Policy $p, array $in): void
    {
        $p->riders()->delete();
        foreach (array_values((array) ($in['riders'] ?? [])) as $r) {
            $p->riders()->create([
                'code' => mb_strtoupper(trim((string) ($r['code'] ?? ''))) ?: null,
                'description' => trim($r['description']),
                'sum_assured_cents' => $r['sumAssuredCents'] ?? null,
                'contract_status' => $r['contractStatus'] ?? 'in_force',
                'premium_status' => $r['premiumStatus'] ?? 'premium_paying',
            ]);
        }
        $p->funds()->delete();
        foreach (array_values((array) ($in['funds'] ?? [])) as $f) {
            $units = is_numeric($f['unitBalance'] ?? null) ? (float) $f['unitBalance'] : null;
            $price = is_numeric($f['unitPrice'] ?? null) ? (float) $f['unitPrice'] : null;
            $p->funds()->create([
                'fund_name' => trim($f['fundName']),
                'unit_balance' => $units,
                'unit_price' => $price,
                'price_date' => ($f['priceDate'] ?? null) ?: null,
                // The insurer's own figure wins; otherwise units x price.
                'fund_value_cents' => $f['fundValueCents'] ?? (int) round($units * $price * 100),
            ]);
        }
    }

    private function syncBeneficiaries(Policy $p, array $bens): void
    {
        $p->beneficiaries()->delete();
        foreach ($bens as $b) {
            $p->beneficiaries()->create(['name' => trim($b['name']), 'relationship' => $b['relationship'], 'birth_date' => ($b['birthDate'] ?? null) ?: null, 'percent' => (int) $b['percent'], 'designation' => $b['designation'] ?? 'primary', 'irrevocable' => (bool) ($b['irrevocable'] ?? false)]);
        }
    }

    /**
     * Rolling premium schedule (advisor's rule): show ONE upcoming installment. When it passes its due date unpaid,
     * it stays (as overdue) and the next one is added. Installments before the schedule started are not back-filled
     * (the system can't know whether they were paid). Safe to call repeatedly: it only adds what is missing.
     *
     * @return int installments created
     */
    public static function generateInstallments(Policy $p): int
    {
        if (! $p->isActive()) {
            return 0;
        }
        if (! $p->owesPremiums()) {
            // Fully paid, premium waived or single pay: no premiums are expected. Unpaid installments with nothing
            // recorded on them are removed (they would show as overdue); any with a payment or follow-up stay as history.
            self::untouched($p->installments())->delete();

            return 0;
        }
        $today = Manila::today();
        $issue = $p->issue_date->toDateString();
        $day = min((int) substr($issue, 8, 2), 28);
        $due = substr($issue, 0, 8).str_pad((string) $day, 2, '0', STR_PAD_LEFT);
        $step = Premiums::MODE_MONTHS[$p->mode];
        $rows = $p->installments()->get(['installment_no', 'due_date']);
        $existingNos = $rows->pluck('installment_no')->all();
        $existingDates = $rows->map(fn ($i) => $i->due_date->toDateString())->all();
        $lastDue = $rows->isEmpty() ? null : max($existingDates);
        // The insurer's paid-to date (from the Policy Information Report) is the next premium due: premiums from it
        // onwards are unpaid; earlier ones were paid. Without it, nothing before the schedule started is back-filled.
        $paidTo = $p->paid_to_date?->toDateString();

        $no = 1;
        $made = 0;
        for ($guard = 0; $guard < 1200; $guard++) {
            // Past dates are only filled after the schedule's latest installment (missed payments become overdue);
            // the first date from today on is the one upcoming installment.
            $wanted = $paidTo !== null
                ? $due >= $paidTo
                : ($due >= $today || ($lastDue !== null && $due > $lastDue));
            if ($wanted && ! in_array($due, $existingDates, true) && ! in_array($no, $existingNos, true)) {
                $p->installments()->create(['installment_no' => $no, 'due_date' => $due, 'amount_cents' => $p->premium_cents]);
                $made++;
            }
            if ($due >= $today && ($paidTo === null || $due >= $paidTo)) {
                break;
            }
            $due = Manila::addMonths($due, $step);
            $no++;
        }

        // Only one upcoming installment: remove later ones made by the old 60-day rule, but only when nothing is
        // recorded on them (no payment, follow-up or email draft), so no history is ever lost.
        self::untouched($p->installments()->whereDate('due_date', '>', $due))->delete();

        return $made;
    }

    /** Installments with nothing recorded on them (no payment, follow-up or email draft) and not waived. */
    private static function untouched($query)
    {
        return $query->where('waived', false)->whereDoesntHave('payments')->whereDoesntHave('followUps')
            ->whereNotExists(fn ($q) => $q->selectRaw('1')->from('email_messages')->whereColumn('email_messages.related_installment_id', 'installments.id'));
    }

    /** Brings every active policy of the advisor up to date with the rolling schedule (runs when data is loaded). */
    public static function topUpSchedules(User $user): void
    {
        Policy::ownedBy($user)->whereIn('status', Policy::ACTIVE_STATUSES)->get()->each(fn (Policy $p) => self::generateInstallments($p));
    }

    public function create(array $in): Policy
    {
        if (! in_array($in['status'] ?? '', ['pending', 'in_force'], true)) {
            Errors::fail('status', 'A new policy starts as Pending or In force.');
        }
        $owner = $this->validate($in);

        return DB::transaction(function () use ($in, $owner) {
            $p = new Policy(['status' => $in['status']]);
            $this->apply($p, $in);
            $p->user_id = $this->user->id;
            $p->save();
            $this->syncBeneficiaries($p, array_values($in['beneficiaries'] ?? []));
            $this->syncRidersAndFunds($p, $in);
            $this->snapshotFunds($p);
            $this->event($p, 'created', 'Policy registered');
            // A client's issue year is their earliest policy: registering an older policy moves it back.
            if ($owner->status !== 'prospect' && (! $owner->client_since || $p->issue_date->toDateString() < $owner->client_since->toDateString())) {
                $owner->client_since = $p->issue_date->toDateString();
                $owner->save();
            }
            if ($p->isActive()) {
                self::generateInstallments($p);
                ServicingService::ensureDelivery($p);
            }
            ActivityFeed::push($this->user, 'policy', 'Policy registered for '.ClientService::fullName($owner).': '.$p->policy_number, $owner->id);

            return $p;
        });
    }

    /**
     * Saves a policy read from the insurer's Policy Information Report (the advisor reviewed it in the preview).
     * Creates the policy, or brings an existing one (same policy number) up to date with the report, including its
     * status as recorded by the insurer. Must run inside the caller's transaction.
     *
     * @return array{policy: Policy, created: bool}
     */
    public function importReport(array $in): array
    {
        $status = (string) ($in['status'] ?? '');
        if (! array_key_exists($status, self::TRANSITIONS)) {
            Errors::fail('status', 'Choose the contract status.');
        }
        $number = mb_strtoupper(trim((string) ($in['policyNumber'] ?? '')));
        $existing = $number === '' ? null : Policy::ownedBy($this->user)->whereRaw('UPPER(policy_number) = ?', [$number])->first();
        if ($existing && (string) $existing->client_id !== (string) ($in['ownerId'] ?? '')) {
            Errors::fail('policyNumber', "Policy {$number} is already registered for ".ClientService::fullName($existing->client).'. Choose that client as the owner.');
        }
        $owner = $this->validate($in, $existing?->id);

        $p = $existing ?? new Policy;
        $from = $existing?->status;
        $this->apply($p, $in);
        $p->status = $status;
        $p->user_id = $this->user->id;
        $p->save();
        $this->syncBeneficiaries($p, array_values($in['beneficiaries'] ?? []));
        $this->syncRidersAndFunds($p, $in);
        $this->snapshotFunds($p);
        if ($existing) {
            $this->event($p, 'edited', 'Updated from the Policy Information Report'.($in['valuesAsOf'] ?? null ? ' (as of '.$in['valuesAsOf'].')' : ''));
            if ($from !== $status) {
                $this->event($p, 'status', 'Status from the insurer report: '.self::LABEL[$from].' → '.self::LABEL[$status], null, $from, $status);
            }
        } else {
            $this->event($p, 'created', 'Imported from the Policy Information Report');
        }
        if (! $owner->client_since || $p->issue_date->toDateString() < $owner->client_since->toDateString()) {
            $owner->client_since = $p->issue_date->toDateString();
            $owner->save();
        }
        // The insurer says premiums up to the paid-to date are paid: settle older open installments (kept as history).
        if ($p->paid_to_date) {
            $p->installments()->with('payments')->whereDate('due_date', '<', $p->paid_to_date->toDateString())->where('waived', false)->get()
                ->filter(fn (Installment $i) => Premiums::balance($i) > 0)
                ->each(fn (Installment $i) => $i->update(['waived' => true]));
        }
        if ($p->isActive()) {
            self::generateInstallments($p);
            ServicingService::ensureDelivery($p);
        }
        ActivityFeed::push($this->user, 'policy', ($existing ? 'Policy updated from report: ' : 'Policy imported from report: ').$p->policy_number.' — '.ClientService::fullName($owner), $owner->id);

        return ['policy' => $p, 'created' => ! $existing];
    }

    public function update(Policy $p, array $in): void
    {
        if (self::isTerminal($p->status)) {
            throw new BusinessRuleException('BR-POL-03', 'A '.mb_strtolower(self::LABEL[$p->status]).' policy is closed and can no longer be edited.');
        }
        $this->validate($in, $p->id);
        DB::transaction(function () use ($p, $in) {
            $premiumChanged = $p->premium_cents !== $in['premiumCents'] || $p->mode !== $in['mode'];
            $this->apply($p, $in);
            $p->save();
            $this->syncBeneficiaries($p, array_values($in['beneficiaries'] ?? []));
            $this->syncRidersAndFunds($p, $in);
            $this->snapshotFunds($p);
            $this->event($p, 'edited', $premiumChanged ? 'Policy details updated (premium or payment mode changed)' : 'Policy details updated');
            if ($premiumChanged) {
                // Unpaid future installments follow the new premium; paid history is never rewritten.
                $p->installments()->with('payments')->where('due_date', '>=', Manila::today())->get()
                    ->filter(fn (Installment $i) => Premiums::paid($i) === 0)
                    ->each(fn (Installment $i) => $i->update(['amount_cents' => $p->premium_cents]));
            }
            // Fully paid, waived or single pay now: the schedule drops its unpaid installments (and vice versa).
            self::generateInstallments($p);
            ActivityFeed::push($this->user, 'policy', 'Policy updated: '.$p->policy_number, $p->client_id);
        });
    }

    public function changeStatus(Policy $p, array $in): string
    {
        $to = (string) ($in['status'] ?? '');
        if (! in_array($to, self::TRANSITIONS[$p->status] ?? [], true)) {
            throw new BusinessRuleException('BR-POL-03', 'A policy cannot move from '.self::LABEL[$p->status].' to '.(self::LABEL[$to] ?? $to).'.');
        }
        $reason = trim((string) ($in['reason'] ?? ''));
        if (in_array($to, self::REASON_REQUIRED, true) && mb_strlen($reason) < 5) {
            Errors::fail('reason', 'Give a reason (at least 5 characters).');
        }
        if (mb_strlen($reason) > 300) {
            Errors::fail('reason', 'Keep the reason under 300 characters.');
        }
        if ($to === 'lapsed' && ($in['confirmed'] ?? false) !== true) {
            throw new BusinessRuleException('BR-SAFE-01', 'Only you can mark a policy as lapsed, and it must be confirmed.');
        }
        $from = $p->status;
        DB::transaction(function () use ($p, $from, $to, $reason) {
            $p->status = $to;
            $p->save();
            $this->event($p, 'status', 'Status changed from '.self::LABEL[$from].' to '.self::LABEL[$to], $reason ?: null, $from, $to);
            if ($p->isActive()) {
                self::generateInstallments($p);
                ServicingService::ensureDelivery($p);
            }
            ActivityFeed::push($this->user, 'policy', "{$p->policy_number} is now ".self::LABEL[$to], $p->client_id);
        });

        return $to;
    }

    public function addDocument(Policy $p, array $in): array
    {
        $name = (string) ($in['name'] ?? '');
        if ($err = Uploads::check($name, (int) ($in['sizeBytes'] ?? 0), $in['mimeType'] ?? null)) {
            Errors::fail('file', $err);
        }
        if (! in_array($in['category'] ?? '', ['contract', 'application', 'illustration', 'receipt', 'signed_acknowledgement', 'other'], true)) {
            Errors::fail('category', 'Choose a category.');
        }
        $bytes = StoredFiles::decode($in['content'] ?? null, $name);
        $doc = new Document(['category' => $in['category'], 'original_name' => mb_substr($name, 0, 160), 'mime_type' => $in['mimeType'] ?: 'application/pdf', 'size_bytes' => (int) $in['sizeBytes']]);
        $doc->user_id = $this->user->id;
        if ($bytes !== null) {
            StoredFiles::put($doc, $bytes, $name);
        }
        $p->documents()->save($doc);
        $this->event($p, 'document', 'Document added: '.$doc->original_name);

        return ClientService::presentDocument($doc);
    }

    public function removeDocument(Policy $p, string $docId): void
    {
        $doc = $p->documents()->whereKey($docId)->first();
        if ($doc) {
            $doc->delete();
            $this->event($p, 'document', 'Document removed: '.$doc->original_name);
        }
    }

    /** @return Collection<int, Policy> */
    public function all(): Collection
    {
        return Policy::ownedBy($this->user)->with(['client', 'installments.payments'])->get();
    }
}
