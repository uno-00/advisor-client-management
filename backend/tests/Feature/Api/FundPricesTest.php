<?php

namespace Tests\Feature\Api;

use App\Models\FundPrice;
use App\Models\Policy;
use App\Models\User;
use App\Services\FundPriceService;
use App\Services\FundProjectionService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** PRULink Peso Fund prices: read from the public page (faked here), used to estimate today's fund values. */
class FundPricesTest extends TestCase
{
    use RefreshDatabase;

    /** Same structure as the live page (h3 + table), trimmed; includes a Dollar table that must be ignored. */
    private function page(string $equity = '1.57447', string $change = '0.54%'): string
    {
        $row = fn ($name, $a, $b, $c) => "<tr><td width=\"364\"><p>{$name}\u{200B}</p></td><td><p>{$a}</p></td><td><p><b>{$b}</b></p></td><td><p><b><span>{$c}</span></b></p></td></tr>";

        return '<html><body><div class="cmp-text"><h3><b><i></i>PRULink Peso Funds</b></h3><p> </p><table><tbody>'
            .'<tr><th><p><b>Investment of variable life insurance contracts</b></p></th><th><p>24-Nov-26</p></th><th><p>25-Nov-26</p></th><th>Daily Change</th></tr>'
            .'<tr><td colspan="4"><p><b>Moderate</b></p></td></tr>'
            .$row('PRULink Managed Fund', '3.35492', '3.35807', '0.09%')
            .'<tr><td colspan="4"><p><b>Aggressive</b></p></td></tr>'
            .$row('<a href="/x">PRULink Global Tech Navigator Fund</a>', '1.47823', '1.44984', '-1.92%')
            .$row('PRULink Equity Fund', '1.56609', $equity, $change)
            .$row('PRULink Global Market Navigator Fund', '1.52511', '1.49711', '-1.84%')
            .'</tbody></table></div>'
            .'<div><h3><b>PRULink Dollar Funds</b></h3><table><tbody><tr><th>x</th><th><p>24-Nov-26</p></th><th><p>25-Nov-26</p></th><th>Daily Change</th></tr>'
            .$row('PRULink Dollar Bond Fund', '2.58290', '2.57860', '-0.17%')
            .'</tbody></table></div></body></html>';
    }

    public function test_reads_only_the_peso_funds_table(): void
    {
        $t = FundPriceService::parsePesoTable($this->page());
        $this->assertSame(['2026-11-24', '2026-11-25'], $t['dates']);
        $this->assertSame(['managed', 'globaltechnavigator', 'equity', 'globalmarketnavigator'], array_column($t['rows'], 'key'));
        $this->assertSame('Aggressive', $t['rows'][1]['risk']);
        $this->assertSame(-1.92, $t['rows'][1]['change']);
        // Names on the insurer report match the website names.
        $this->assertSame('globalmarketnavigator', FundPriceService::key('PRUlink Global MarketNavigator'));
        $this->assertSame('equity', FundPriceService::key('PRUlink Equity Fund'));
        // OCR misreads of the brand and small typos in the fund name still find the price.
        $this->assertSame('equity', FundPriceService::key('PRUIlink Equity Fund'));
        $this->assertSame('pesobond', FundPriceService::key('PRU1ink Peso Bond Fund'));
    }

    public function test_the_page_shows_the_peso_funds_like_pru_life_uk_lists_them(): void
    {
        Http::fake([FundPriceService::SOURCE_URL => Http::response($this->page())]);
        $this->actingAs(User::factory()->create());

        $res = $this->getJson('/api/v1/fund-prices')->assertOk()->assertJsonPath('data.ok', true)
            ->assertJsonPath('data.dates', ['2026-11-24', '2026-11-25'])
            ->assertJsonPath('data.groups.0.riskClass', 'Moderate')
            ->assertJsonPath('data.groups.0.funds.0.fundName', 'PRULink Managed Fund')
            ->assertJsonPath('data.groups.0.funds.0.previousPrice', 3.35492)
            ->assertJsonPath('data.groups.0.funds.0.latestPrice', 3.35807)
            ->assertJsonPath('data.groups.0.funds.0.dailyChangePct', 0.09)
            ->assertJsonPath('data.groups.1.riskClass', 'Aggressive');
        // Website order kept; no Dollar fund.
        $this->assertSame(['PRULink Global Tech Navigator Fund', 'PRULink Equity Fund', 'PRULink Global Market Navigator Fund'], array_column($res->json('data.groups.1.funds'), 'fundName'));
        $this->assertSame(8, FundPrice::count());
        $this->assertNull(FundPrice::where('fund_key', 'dollarbond')->first());
    }

    public function test_the_next_days_prices_move_the_columns_forward(): void
    {
        $next = str_replace(['24-Nov-26', '25-Nov-26', '1.56609', '1.57447', '0.54%'], ['25-Nov-26', '26-Nov-26', '1.57447', '1.60000', '1.62%'], $this->page());
        Http::fake([FundPriceService::SOURCE_URL => Http::sequence()->push($this->page())->push($next)]);
        $this->actingAs(User::factory()->create());
        $this->postJson('/api/v1/fund-prices/refresh')->assertOk();
        $this->postJson('/api/v1/fund-prices/refresh')->assertOk()
            ->assertJsonPath('data.dates', ['2026-11-25', '2026-11-26'])
            ->assertJsonPath('data.groups.1.funds.1.previousPrice', 1.57447)
            ->assertJsonPath('data.groups.1.funds.1.latestPrice', 1.6)
            ->assertJsonPath('data.groups.1.funds.1.dailyChangePct', 1.62);
        $this->assertSame(12, FundPrice::count()); // history is kept
    }

    public function test_a_failed_fetch_keeps_the_saved_prices_and_reports_it(): void
    {
        $this->actingAs(User::factory()->create());
        Http::fake([FundPriceService::SOURCE_URL => Http::sequence()->push($this->page())->push('<html>maintenance</html>')]);
        $this->postJson('/api/v1/fund-prices/refresh')->assertOk()->assertJsonPath('data.ok', true);

        // The page changes (e.g. maintenance): the saved prices stay and the problem is reported.
        $this->postJson('/api/v1/fund-prices/refresh')->assertOk()
            ->assertJsonPath('data.ok', false)->assertJsonCount(2, 'data.groups');
        $this->assertStringContainsString('Peso Funds', $this->getJson('/api/v1/fund-prices')->json('data.message'));
    }

    public function test_only_checks_the_website_every_few_hours_and_needs_sign_in(): void
    {
        $this->getJson('/api/v1/fund-prices')->assertStatus(401);
        $this->actingAs(User::factory()->create());
        Http::fake([FundPriceService::SOURCE_URL => Http::response($this->page())]);
        $this->getJson('/api/v1/fund-prices')->assertOk();
        $this->getJson('/api/v1/fund-prices')->assertOk();
        Http::assertSentCount(1);
        $this->travel(7)->hours();
        $this->getJson('/api/v1/fund-prices')->assertOk();
        Http::assertSentCount(2);
    }

    public function test_the_policy_shows_the_fund_value_at_the_latest_price(): void
    {
        Http::fake([FundPriceService::SOURCE_URL => Http::response($this->page())]);
        $this->actingAs($u = User::factory()->create());
        $this->postJson('/api/v1/fund-prices/refresh')->assertOk();

        $c = $u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => 'active', 'birth_date' => '1980-01-01']);
        $id = $this->postJson('/api/v1/policies', [
            'ownerId' => (string) $c->id, 'policyNumber' => 'PL-FUND', 'productName' => 'Sample Plan', 'productType' => 'investment_linked', 'status' => 'in_force',
            'issueDate' => '2020-03-21', 'premiumCents' => 300000, 'mode' => 'monthly', 'paymentMethod' => 'gcash',
            'insured' => ['name' => 'Rosa Lim', 'relationship' => 'self'], 'beneficiaries' => [],
            'funds' => [
                ['fundName' => 'PRUIlink Equity Fund', 'unitBalance' => 1000, 'unitPrice' => 1.5, 'priceDate' => '2026-11-20', 'fundValueCents' => 150000],
                ['fundName' => 'PRUlink Global MarketNavigator', 'unitBalance' => 2000, 'unitPrice' => 1.5, 'priceDate' => '2026-11-20', 'fundValueCents' => 300000],
            ],
        ])->assertCreated()->json('data.id');

        $this->getJson("/api/v1/policies/{$id}")->assertOk()
            ->assertJsonPath('data.funds.0.latestUnitPrice', 1.57447)
            ->assertJsonPath('data.funds.0.latestPriceDate', '2026-11-25')
            ->assertJsonPath('data.funds.0.currentValueCents', 157447)   // 1,000 × 1.57447
            ->assertJsonPath('data.funds.1.currentValueCents', 299422)   // 2,000 × 1.49711
            ->assertJsonPath('data.currentFundValueCents', 456869)
            ->assertJsonPath('data.fundValueCents', 450000);             // the report's figure is kept
    }

    /** PRULink Assurance Account Plus: premiums paid since the report buy units (allocation by policy year), plus a projection. */
    public function test_assurance_account_plus_adds_new_premiums_and_projects_future_values(): void
    {
        $this->travelTo(Carbon::parse('2026-11-29 09:00', 'Asia/Manila'));
        Http::fake([FundPriceService::SOURCE_URL => Http::response($this->page())]);
        $this->actingAs($u = User::factory()->create());
        $this->postJson('/api/v1/fund-prices/refresh')->assertOk();

        $c = $u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => 'active', 'birth_date' => '1990-06-01']);
        $id = $this->postJson('/api/v1/policies', [
            'ownerId' => (string) $c->id, 'policyNumber' => 'PL-PAA', 'productName' => 'PRULINK ASSURANCE ACCOUNT PLUS', 'productType' => 'investment_linked', 'status' => 'in_force',
            'issueDate' => '2020-03-21', 'premiumCents' => 300000, 'mode' => 'monthly', 'paymentMethod' => 'gcash', 'valuesAsOf' => '2026-11-20',
            'insured' => ['name' => 'Rosa Lim', 'relationship' => 'self'], 'beneficiaries' => [],
            'funds' => [
                ['fundName' => 'PRUlink Equity Fund', 'unitBalance' => 1000, 'unitPrice' => 1.5, 'priceDate' => '2026-11-20', 'fundValueCents' => 150000],
                ['fundName' => 'PRUlink Managed Fund', 'unitBalance' => 1000, 'unitPrice' => 3, 'priceDate' => '2026-11-20', 'fundValueCents' => 300000],
            ],
        ])->assertCreated()->json('data.id');

        // The Nov 21 premium (policy year 7 → 100% allocated) is paid on Nov 25, after the report of Nov 20.
        $inst = Policy::find($id)->installments()->create(['installment_no' => 80, 'due_date' => '2026-11-21', 'amount_cents' => 300000]);
        $this->postJson("/api/v1/payments/installments/{$inst->id}", ['amountCents' => 300000, 'date' => '2026-11-25', 'method' => 'gcash'])->assertCreated();

        // Split like the report (1/3 Equity, 2/3 Managed): ₱1,000 buys Equity at 1.57447, ₱2,000 buys Managed at 3.35807.
        $res = $this->getJson("/api/v1/policies/{$id}")->assertOk()
            // (1,000 + 635.135 units) × 1.57447 = ₱2,574.47 and (1,000 + 595.586) × 3.35807 = ₱5,358.07, less the contract's
            // policy fee since the report (₱33.33 × 9 days / 30.44 = ₱9.86, split 1/3 and 2/3; no sum assured → no insurance charge).
            ->assertJsonPath('data.funds.0.currentValueCents', 257118)
            ->assertJsonPath('data.funds.1.currentValueCents', 535150)
            ->assertJsonPath('data.currentFundValueCents', 792268)
            ->assertJsonPath('data.fundProjection.charges.source', 'contract')
            ->assertJsonPath('data.fundProjection.charges.monthlyCents', 3333)
            ->assertJsonPath('data.fundProjection.amcPct', 1.94)
            ->assertJsonPath('data.fundProjection.plan', 'PRULink Assurance Account Plus')
            ->assertJsonPath('data.fundProjection.policyYear', 7)
            ->assertJsonPath('data.fundProjection.allocationPct', 100)
            ->assertJsonPath('data.fundProjection.paymentsSinceReport', 1)
            ->assertJsonPath('data.fundProjection.rows.0.yearsFromNow', 1)
            ->assertJsonPath('data.fundProjection.rows.0.age', 37);
        // Year 1 at 4% less the funds' AMC (1/3 × 2.25% + 2/3 × 1.79% = 1.9433%):
        // ₱7,922.68 × 1.020567 + (₱36,000 − ₱399.96 policy fees) × 1.0102833 = ₱44,051.75
        $this->assertSame(4405175, $res->json('data.fundProjection.rows.0.values.4'));
        $this->assertCount(7, $res->json('data.fundProjection.rows'));
        $this->assertGreaterThan($res->json('data.fundProjection.rows.6.values.4'), $res->json('data.fundProjection.rows.6.values.10'));
    }

    public function test_allocation_schedule_by_policy_year(): void
    {
        $s = FundProjectionService::scheduleFor('PRULink Assurance Account Plus');
        $this->assertNotNull($s);
        $this->assertNull(FundProjectionService::scheduleFor('PRULife Your Term'));
        $this->assertSame([0, 50, 50, 100, 100], array_map(fn ($y) => FundProjectionService::allocationPct($s, $y), [1, 2, 3, 4, 9]));
        $this->assertSame(1, FundProjectionService::policyYear('2020-03-21', '2021-03-20'));
        $this->assertSame(2, FundProjectionService::policyYear('2020-03-21', '2021-03-21'));
    }

    public function test_elite_series_schedules_by_plan_name(): void
    {
        $pct = fn (string $plan, int $year) => FundProjectionService::allocationPct(FundProjectionService::scheduleFor($plan), $year);
        $this->assertSame([70, 85, 95, 95, 100, 100], array_map(fn ($y) => $pct('PRULINK ELITE 5', $y), [1, 2, 3, 4, 5, 9]));
        $this->assertSame([60, 75, 95, 95, 100], array_map(fn ($y) => $pct('PRULink Elite 7', $y), [1, 2, 3, 4, 5]));
        $this->assertSame([50, 70, 95, 95, 100], array_map(fn ($y) => $pct('PRULINK ELITE 10', $y), [1, 2, 3, 4, 5]));
        $this->assertSame([40, 60, 85, 95, 100], array_map(fn ($y) => $pct('PRULink Elite15', $y), [1, 2, 3, 4, 5]));
        $this->assertSame('PRULink Elite 15', FundProjectionService::scheduleFor('PRULINK ELITE 15')['plan']); // not Elite 5
        $this->assertSame(10, FundProjectionService::scheduleFor('PRULINK ELITE 10')['payYears']);
        $this->assertNull(FundProjectionService::scheduleFor('PRULINK ELITE'));
        // Wording of the plan description varies: still the right schedule.
        $this->assertSame('PRULink Elite 10', FundProjectionService::scheduleFor('PRULINK ELITE PROTECTOR 10')['plan']);
        $this->assertSame('PRULink Elite 15', FundProjectionService::scheduleFor('PRULink Elite Protector Series 15')['plan']);
        $this->assertSame('PRULink Assurance Account Plus', FundProjectionService::scheduleFor('PAA PLUS')['plan']);
        $this->assertNull(FundProjectionService::scheduleFor('PRULink Assurance Account'));
    }

    public function test_elite_projection_stops_premiums_after_the_paying_term(): void
    {
        $this->travelTo(Carbon::parse('2026-11-29 09:00', 'Asia/Manila'));
        Http::fake([FundPriceService::SOURCE_URL => Http::response($this->page())]);
        $this->actingAs($u = User::factory()->create());
        $this->postJson('/api/v1/fund-prices/refresh')->assertOk();
        $c = $u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => 'active', 'birth_date' => '1990-06-01']);
        $id = $this->postJson('/api/v1/policies', [
            'ownerId' => (string) $c->id, 'policyNumber' => 'PL-ELITE5', 'productName' => 'PRULINK ELITE 5', 'productType' => 'investment_linked', 'status' => 'in_force',
            'issueDate' => '2023-01-10', 'premiumCents' => 5000000, 'mode' => 'annual', 'paymentMethod' => 'gcash', 'valuesAsOf' => '2026-11-20',
            'insured' => ['name' => 'Rosa Lim', 'relationship' => 'self'], 'beneficiaries' => [],
            'funds' => [['fundName' => 'PRULink Equity Fund', 'unitBalance' => 1000, 'unitPrice' => 1.5, 'priceDate' => '2026-11-20', 'fundValueCents' => 150000]],
        ])->assertCreated()->json('data.id');

        $p = $this->getJson("/api/v1/policies/{$id}")->assertOk()
            ->assertJsonPath('data.fundProjection.plan', 'PRULink Elite 5')
            ->assertJsonPath('data.fundProjection.payYears', 5)
            ->assertJsonPath('data.fundProjection.policyYear', 4)
            ->assertJsonPath('data.fundProjection.allocationPct', 95)
            ->json('data.fundProjection.rows');
        // Policy years 4 and 5 still pay ₱50,000; from policy year 6 on, no more premiums.
        $this->assertSame([5000000, 10000000, 10000000, 10000000], array_slice(array_column($p, 'premiumsPaidCents'), 0, 4));
    }
}
