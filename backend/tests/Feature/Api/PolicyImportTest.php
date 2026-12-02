<?php

namespace Tests\Feature\Api;

use App\Models\Client;
use App\Models\Installment;
use App\Models\Policy;
use App\Models\PolicyFundSnapshot;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/** "Import from PDF": what was read from a Policy Information Report is saved as client + policy (made-up data). */
class PolicyImportTest extends TestCase
{
    use RefreshDatabase;

    private function report(array $over = []): array
    {
        return array_replace_recursive([
            'client' => ['firstName' => 'Maria', 'middleName' => 'Reyes', 'lastName' => 'Santos', 'address' => 'Sample Rd Barangay Uno Sample Province', 'mailingAddress' => 'Sample Rd Barangay Uno Sample Province'],
            'policy' => [
                'policyNumber' => '99990001', 'productName' => 'PRULINK ASSURANCE ACCOUNT PLUS', 'productType' => 'investment_linked', 'planCode' => 'PLPP',
                'status' => 'in_force', 'issueDate' => '2020-03-21', 'effectiveDate' => '2020-03-21', 'branchName' => 'Sample Branch Inc.', 'currency' => 'PHP',
                'premiumStatus' => 'premium_paying', 'premiumCents' => 300000, 'mode' => 'monthly', 'paymentMethod' => 'token_payment',
                'sumAssuredCents' => 250000000, 'netCashValueCents' => 0, 'accumulatedDividendCents' => 0, 'singlePremiumCents' => 0,
                'nonForfeitureStatus' => 'N/A', 'dividendOption' => 'N/A', 'paidToDate' => '2026-10-21', 'valuesAsOf' => '2026-11-27',
                'insured' => ['name' => 'Maria Reyes Santos', 'relationship' => 'self'],
                'riders' => [['code' => 'PPTD', 'description' => 'Total & Permanent Disability', 'sumAssuredCents' => 100000000, 'contractStatus' => 'in_force', 'premiumStatus' => 'premium_paying']],
                'funds' => [['fundName' => 'Sample Equity Fund', 'unitBalance' => 1000, 'unitPrice' => 1.57, 'priceDate' => '2026-11-26', 'fundValueCents' => 157000]],
                'beneficiaries' => [
                    ['name' => 'Ana Reyes Santos', 'relationship' => 'sibling', 'birthDate' => '1998-10-20', 'percent' => 60, 'designation' => 'primary', 'irrevocable' => false],
                    ['name' => 'Rosa Reyes Santos', 'relationship' => 'parent', 'birthDate' => '1959-01-04', 'percent' => 40, 'designation' => 'primary', 'irrevocable' => false],
                ],
            ],
        ], $over);
    }

    public function test_imports_a_new_client_and_policy_with_the_paid_to_schedule(): void
    {
        $this->travelTo(Carbon::parse('2026-11-29 09:00', 'Asia/Manila'));
        $this->actingAs(User::factory()->create());

        $res = $this->postJson('/api/v1/policies/import', $this->report())->assertCreated()
            ->assertJsonPath('data.policyCreated', true)->assertJsonPath('data.clientCreated', true);
        $client = Client::find($res->json('data.clientId'));
        $this->assertSame('Santos', $client->last_name);
        $this->assertSame('Reyes', $client->middle_name);
        $this->assertSame('active', $client->status);
        $this->assertSame('2020-03-21', $client->client_since->toDateString());
        $this->assertEqualsCanonicalizing(['Imported', 'Needs birth date', 'Needs contact details'], $client->tags()->pluck('tag')->all());
        $this->assertNull($client->mailing_line1); // same as the residence address

        $id = $res->json('data.policyId');
        $this->getJson("/api/v1/policies/{$id}")->assertOk()
            ->assertJsonPath('data.planCode', 'PLPP')->assertJsonPath('data.paymentMethod', 'token_payment')
            ->assertJsonCount(1, 'data.riders')->assertJsonCount(1, 'data.funds')->assertJsonCount(2, 'data.beneficiaries')
            ->assertJsonPath('data.history.0.message', 'Imported from the Policy Information Report');

        // Paid to Oct 21: Oct 21 and Nov 21 are unpaid (overdue), Dec 21 is the upcoming one.
        $dates = Installment::where('policy_id', $id)->orderBy('due_date')->get()->map(fn ($i) => $i->due_date->toDateString())->all();
        $this->assertSame(['2026-10-21', '2026-11-21', '2026-12-21'], $dates);
        $this->getJson('/api/v1/payments?status=overdue&q=99990001')->assertJsonPath('meta.total', 2);
    }

    public function test_a_newer_report_updates_the_same_policy_and_settles_premiums_before_the_new_paid_to_date(): void
    {
        $this->travelTo(Carbon::parse('2026-11-29 09:00', 'Asia/Manila'));
        $this->actingAs(User::factory()->create());
        $first = $this->postJson('/api/v1/policies/import', $this->report())->json('data');

        $newer = $this->report(['policy' => ['paidToDate' => '2026-12-21', 'valuesAsOf' => '2026-11-29', 'funds' => [['fundName' => 'Sample Equity Fund', 'unitBalance' => 1100, 'unitPrice' => 1.6, 'priceDate' => '2026-11-28', 'fundValueCents' => 176000]]]]);
        $this->postJson('/api/v1/policies/import', array_merge($newer, ['clientId' => $first['clientId']]))->assertOk()
            ->assertJsonPath('data.policyCreated', false)->assertJsonPath('data.clientCreated', false)->assertJsonPath('data.policyId', $first['policyId']);

        $this->assertSame(1, Policy::count());
        $this->assertSame(1, Client::count());
        $this->getJson("/api/v1/policies/{$first['policyId']}")->assertJsonPath('data.funds.0.fundValueCents', 176000)->assertJsonPath('data.paidToDate', '2026-12-21');
        // Oct 21 and Nov 21 are now settled per the insurer; nothing overdue.
        $this->getJson('/api/v1/payments?status=overdue')->assertJsonPath('meta.total', 0);
        $this->assertSame(2, Installment::where('policy_id', $first['policyId'])->where('waived', true)->count());
    }

    public function test_status_from_the_report_and_validation(): void
    {
        $this->actingAs(User::factory()->create());
        $this->postJson('/api/v1/policies/import', $this->report(['client' => ['firstName' => ''], 'policy' => ['premiumCents' => 50]]))
            ->assertStatus(422)->assertJsonValidationErrors(['client.firstName']);
        $this->assertSame(0, Client::count()); // nothing saved

        $this->postJson('/api/v1/policies/import', $this->report(['policy' => ['premiumCents' => 50]]))->assertStatus(422)->assertJsonValidationErrors(['premiumCents']);
        $this->assertSame(0, Client::count()); // the new client was rolled back too

        $res = $this->postJson('/api/v1/policies/import', $this->report(['policy' => ['status' => 'lapsed']]))->assertCreated();
        $this->assertSame('lapsed', Policy::find($res->json('data.policyId'))->status);
        $this->assertSame(0, Installment::count()); // no schedule for a lapsed policy
    }

    public function test_existing_client_and_isolation(): void
    {
        $a = User::factory()->create();
        $b = User::factory()->create();
        $this->actingAs($a);
        $prospect = $a->clients()->create(['first_name' => 'Maria', 'last_name' => 'Santos', 'status' => 'prospect', 'email' => 'maria@example.com']);
        $res = $this->postJson('/api/v1/policies/import', array_merge($this->report(), ['clientId' => (string) $prospect->id]))->assertCreated();
        $this->assertSame((string) $prospect->id, $res->json('data.clientId'));
        $this->assertSame('active', $prospect->fresh()->status); // a prospect with a policy is a client
        $this->assertSame('Sample Rd Barangay Uno Sample Province', $prospect->fresh()->address_line1);

        // Another advisor can't attach to this client, and the same policy number is theirs to use.
        $this->actingAs($b);
        $this->postJson('/api/v1/policies/import', array_merge($this->report(), ['clientId' => (string) $prospect->id]))->assertNotFound();
        $this->postJson('/api/v1/policies/import', $this->report())->assertCreated();

        // Same policy number under a different client of the same advisor is refused.
        $this->actingAs($a);
        $this->postJson('/api/v1/policies/import', $this->report(['client' => ['firstName' => 'Other', 'lastName' => 'Person']]))
            ->assertStatus(422)->assertJsonValidationErrors(['policyNumber']);
    }

    public function test_policy_delivery_follows_the_advisors_choice(): void
    {
        $this->travelTo(Carbon::parse('2026-11-29 09:00', 'Asia/Manila'));
        $this->actingAs(User::factory()->create());

        // Old policy: already delivered, so its Policy Delivery follow-up (After Sales) is completed.
        $old = $this->postJson('/api/v1/policies/import', array_merge($this->report(), ['delivery' => 'delivered']))->json('data.policyId');
        $this->getJson('/api/v1/after-sales')->assertJsonCount(1, 'data')->assertJsonPath('data.0.type', 'policy_delivery')->assertJsonPath('data.0.stage', 'completed')->assertJsonPath('data.0.policyId', $old);

        // New policy: to deliver (default): the follow-up starts at Initial Email.
        $this->postJson('/api/v1/policies/import', $this->report(['client' => ['firstName' => 'Juan', 'lastName' => 'Cruz'], 'policy' => ['policyNumber' => '99990002', 'issueDate' => '2026-11-20', 'paidToDate' => '2026-12-20']]))->assertCreated();
        $this->getJson('/api/v1/after-sales?stage=initial_email')->assertJsonCount(1, 'data')->assertJsonPath('data.0.policyNumber', '99990002');
        $this->getJson('/api/v1/payments?q=99990002')->assertJsonPath('meta.total', 1);
    }

    /** Option 3: with two reports of the same policy, the monthly charges come from the client's own reports. */
    public function test_monthly_charges_are_worked_out_from_two_reports(): void
    {
        $this->travelTo(Carbon::parse('2026-11-29 09:00', 'Asia/Manila'));
        $this->actingAs(User::factory()->create());
        $fund = fn ($units, $price, $value) => [['fundName' => 'Sample Equity Fund', 'unitBalance' => $units, 'unitPrice' => $price, 'priceDate' => '2026-10-26', 'fundValueCents' => $value]];

        // October report: 1,000 units at 1.50; paid to Oct 21.
        $first = $this->postJson('/api/v1/policies/import', $this->report(['policy' => ['valuesAsOf' => '2026-10-27', 'paidToDate' => '2026-10-21', 'funds' => $fund(1000, 1.5, 150000)]]))->assertCreated()->json('data');
        // One report: PAA Plus charges from its contract (₱2.5M × 1.56 / 1,000 / 12 = ₱325 + ₱33.33 policy fee).
        $this->getJson("/api/v1/policies/{$first['policyId']}")->assertJsonPath('data.fundProjection.charges.source', 'contract')
            ->assertJsonPath('data.fundProjection.charges.monthlyCents', 35833);

        // November report: one ₱3,000 premium (policy year 7 → 100% invested), 2,800 units at 1.60 = ₱4,480.
        // Charges = 1,000 × 1.60 + 3,000 − 4,480 = ₱120 over 31 days → ₱117.82 a month.
        $this->postJson('/api/v1/policies/import', array_merge($this->report(['policy' => ['valuesAsOf' => '2026-11-27', 'paidToDate' => '2026-11-21', 'funds' => $fund(2800, 1.6, 448000)]]), ['clientId' => $first['clientId']]))->assertOk();
        $this->assertSame(2, PolicyFundSnapshot::where('policy_id', $first['policyId'])->count());

        $this->getJson("/api/v1/policies/{$first['policyId']}")->assertOk()
            ->assertJsonPath('data.fundProjection.charges.source', 'reports')
            ->assertJsonPath('data.fundProjection.charges.monthlyCents', 11782)
            ->assertJsonPath('data.fundProjection.charges.from', '2026-10-27')
            ->assertJsonPath('data.fundProjection.charges.to', '2026-11-27');
    }

    /** Option 4: until there are two reports, the estimate per plan from Settings is used. */
    public function test_plan_estimate_from_settings_is_deducted_until_there_are_two_reports(): void
    {
        $this->travelTo(Carbon::parse('2026-11-29 09:00', 'Asia/Manila'));
        $this->actingAs(User::factory()->create());
        // PAA Plus uses its contract, so Settings only lists the plans without contract details.
        $plans = array_column($this->getJson('/api/v1/settings')->json('data.planCharges'), 'plan');
        $this->assertNotContains('PRULink Assurance Account Plus', $plans);
        $this->assertNotContains('PRULink Elite 10', $plans); // has contract details now
        $this->assertContains('PRULink Elite 7', $plans);
        $this->putJson('/api/v1/settings/plan-charges', ['planCharges' => [['plan' => 'PRULink Assurance Account Plus', 'type' => 'pct_premium', 'value' => 10]]])
            ->assertStatus(422)->assertJsonValidationErrors(['planCharges.0.plan']);
        $this->putJson('/api/v1/settings/plan-charges', ['planCharges' => [['plan' => 'PRULink Elite 7', 'type' => 'pct_premium', 'value' => 150]]])
            ->assertStatus(422)->assertJsonValidationErrors(['planCharges.0.value']);
        // 10% of the ₱36,000 annual premium a year = ₱300 a month.
        $this->putJson('/api/v1/settings/plan-charges', ['planCharges' => [['plan' => 'PRULink Elite 7', 'type' => 'pct_premium', 'value' => 10]]])->assertNoContent();

        $id = $this->postJson('/api/v1/policies/import', $this->report(['policy' => ['productName' => 'PRULINK ELITE 7', 'valuesAsOf' => '2026-11-20']]))->assertCreated()->json('data.policyId');
        $res = $this->getJson("/api/v1/policies/{$id}")->assertOk()
            ->assertJsonPath('data.fundProjection.charges.source', 'plan')
            ->assertJsonPath('data.fundProjection.charges.monthlyCents', 30000)
            ->assertJsonPath('data.fundProjection.charges.sinceReportCents', 8871); // ₱300 × 9 days / 30.44
        // With charges, each projected year grows by ₱3,600 less than without.
        $this->assertSame('PRULink Elite 7', $res->json('data.fundProjection.plan'));
        $this->assertNull($res->json('data.fundProjection.amcPct')); // no contract details for Elite yet
    }

    /** PRULink Elite Protector 10 contract: PhP 10.17 per 1,000 of the sum assured a year; policy fee 33.33, then 16.67. */
    public function test_elite_protector_10_charges_from_its_contract(): void
    {
        $this->travelTo(Carbon::parse('2026-11-29 09:00', 'Asia/Manila'));
        $this->actingAs(User::factory()->create());

        // Still paying (policy year 7 of 10): ₱2.5M × 10.17 / 1,000 / 12 = ₱2,118.75 + ₱33.33.
        $id = $this->postJson('/api/v1/policies/import', $this->report(['policy' => ['productName' => 'PRULINK ELITE PROTECTOR 10']]))->assertCreated()->json('data.policyId');
        $this->getJson("/api/v1/policies/{$id}")->assertOk()
            ->assertJsonPath('data.fundProjection.plan', 'PRULink Elite 10')
            ->assertJsonPath('data.fundProjection.charges.source', 'contract')
            ->assertJsonPath('data.fundProjection.charges.insuranceCents', 211875)
            ->assertJsonPath('data.fundProjection.charges.policyFeeCents', 3333)
            ->assertJsonPath('data.fundProjection.charges.monthlyCents', 215208)
            ->assertJsonPath('data.fundProjection.charges.afterTermMonthlyCents', 213542);

        // Past the 10-year paying period (issued 2014 → policy year 13): the lower ₱16.67 policy fee.
        $old = $this->postJson('/api/v1/policies/import', $this->report(['client' => ['firstName' => 'Juan', 'lastName' => 'Cruz'], 'policy' => ['policyNumber' => '99990077', 'productName' => 'PRULINK ELITE PROTECTOR 10', 'issueDate' => '2014-03-21', 'effectiveDate' => '2014-03-21']]))->assertCreated()->json('data.policyId');
        $this->getJson("/api/v1/policies/{$old}")->assertJsonPath('data.fundProjection.charges.policyFeeCents', 1667)
            ->assertJsonPath('data.fundProjection.charges.monthlyCents', 213542);
    }
}
