<?php

namespace Tests\Feature\Api;

use App\Models\Client;
use App\Models\Installment;
use App\Models\Policy;
use App\Models\User;
use App\Support\Manila;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PoliciesPaymentsApiTest extends TestCase
{
    use RefreshDatabase;

    private function client(User $u, string $status = 'active'): Client
    {
        return $u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => $status, 'birth_date' => '1980-01-01', 'client_since' => '2024-01-01']);
    }

    private function policy(Client $c, array $over = []): array
    {
        return array_merge([
            'ownerId' => (string) $c->id, 'policyNumber' => 'pl-1001', 'productName' => 'PRULife Plan', 'productType' => 'life',
            'status' => 'in_force', 'issueDate' => '2021-06-10', 'premiumCents' => 250000, 'mode' => 'monthly', 'paymentMethod' => 'auto_debit',
            'sumAssuredCents' => 100000000, 'insured' => ['name' => 'Rosa Lim', 'relationship' => 'self'],
            'beneficiaries' => [['name' => 'Ana Lim', 'relationship' => 'child', 'percent' => 60], ['name' => 'Ben Lim', 'relationship' => 'child', 'percent' => 40]],
        ], $over);
    }

    public function test_register_policy_generates_installments_and_moves_issue_year(): void
    {
        $this->actingAs($u = User::factory()->create());
        $c = $this->client($u);
        $id = $this->postJson('/api/v1/policies', $this->policy($c))->assertCreated()->json('data.id');

        $this->assertSame('2021-06-10', $c->fresh()->client_since->toDateString());
        $this->assertGreaterThan(0, Installment::where('policy_id', $id)->count());

        $this->getJson('/api/v1/policies')->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.policyNumber', 'PL-1001')
            ->assertJsonPath('data.0.annualPremiumCents', 3000000)->assertJsonPath('data.0.ownerName', 'Rosa Lim');
        $this->getJson("/api/v1/policies/{$id}")->assertOk()
            ->assertJsonPath('data.insured.name', 'Rosa Lim')->assertJsonCount(2, 'data.beneficiaries')
            ->assertJsonPath('data.history.0.kind', 'created')->assertJsonPath('data.editable', true)
            ->assertJsonPath('data.allowedStatuses', ['lapsed', 'surrendered', 'matured', 'cancelled']);
        $this->getJson('/api/v1/policies/owners')->assertJsonPath('data.0.name', 'Rosa Lim');
        $this->getJson("/api/v1/clients/{$c->id}")->assertJsonPath('data.policies.0.policyNumber', 'PL-1001');
    }

    public function test_policy_validation_rules(): void
    {
        $this->actingAs($u = User::factory()->create());
        $c = $this->client($u);
        $prospect = $this->client($u, 'prospect');
        $this->postJson('/api/v1/policies', $this->policy($c))->assertCreated();

        $this->postJson('/api/v1/policies', $this->policy($c))->assertStatus(422)->assertJsonValidationErrors(['policyNumber']);
        $this->postJson('/api/v1/policies', $this->policy($prospect, ['policyNumber' => 'PL-2000']))->assertStatus(422)->assertJsonValidationErrors(['ownerId']);
        $this->postJson('/api/v1/policies', $this->policy($c, ['policyNumber' => 'PL-3000', 'beneficiaries' => [['name' => 'Ana', 'relationship' => 'child', 'percent' => 50]]]))
            ->assertStatus(422)->assertJsonValidationErrors(['beneficiaries']);
        $this->postJson('/api/v1/policies', $this->policy($c, ['policyNumber' => 'PL-4000', 'premiumCents' => 50, 'insured' => ['name' => '']]))
            ->assertStatus(422)->assertJsonValidationErrors(['premiumCents', 'insured.name']);
        $this->postJson('/api/v1/policies', $this->policy($c, ['policyNumber' => 'PL-5000', 'status' => 'lapsed']))->assertStatus(422)->assertJsonValidationErrors(['status']);
    }

    public function test_status_changes_follow_the_rules_and_never_auto_lapse(): void
    {
        $this->actingAs($u = User::factory()->create());
        $id = $this->postJson('/api/v1/policies', $this->policy($this->client($u)))->json('data.id');

        $this->postJson("/api/v1/policies/{$id}/status", ['status' => 'pending'])->assertStatus(409)->assertJsonPath('rule', 'BR-POL-03');
        $this->postJson("/api/v1/policies/{$id}/status", ['status' => 'lapsed'])->assertStatus(422)->assertJsonValidationErrors(['reason']);
        $this->postJson("/api/v1/policies/{$id}/status", ['status' => 'lapsed', 'reason' => 'Unpaid for 90 days'])->assertStatus(409)->assertJsonPath('rule', 'BR-SAFE-01');
        $this->postJson("/api/v1/policies/{$id}/status", ['status' => 'lapsed', 'reason' => 'Unpaid for 90 days', 'confirmed' => true])->assertJsonPath('data.status', 'lapsed');
        $this->postJson("/api/v1/policies/{$id}/status", ['status' => 'cancelled', 'reason' => 'Client request'])->assertJsonPath('data.status', 'cancelled');
        $this->putJson("/api/v1/policies/{$id}", $this->policy($this->client($u)))->assertStatus(409)->assertJsonPath('rule', 'BR-POL-03');
        $this->getJson("/api/v1/policies/{$id}")->assertJsonPath('data.editable', false)->assertJsonPath('data.history.0.reason', 'Client request');
    }

    public function test_payments_record_verify_and_remove(): void
    {
        $this->actingAs($u = User::factory()->create());
        $c = $this->client($u);
        $id = $this->postJson('/api/v1/policies', $this->policy($c, ['premiumCents' => 300000]))->json('data.id');
        // an overdue installment from last month
        $past = Policy::find($id)->installments()->create(['installment_no' => 99, 'due_date' => Manila::addDays(Manila::today(), -10), 'amount_cents' => 300000]);

        $this->getJson('/api/v1/payments?status=overdue')->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.daysOverdue', 10);
        $this->getJson('/api/v1/payments/summary')->assertJsonPath('data.overdueCount', 1)->assertJsonPath('data.overdueCents', 300000);

        $this->postJson("/api/v1/payments/installments/{$past->id}", ['amountCents' => 400000, 'date' => Manila::today(), 'method' => 'gcash'])
            ->assertStatus(422)->assertJsonValidationErrors(['amountCents']);
        $this->postJson("/api/v1/payments/installments/{$past->id}", ['amountCents' => 100000, 'date' => Manila::addDays(Manila::today(), 1), 'method' => 'gcash'])
            ->assertStatus(422)->assertJsonValidationErrors(['date']);
        $pay = $this->postJson("/api/v1/payments/installments/{$past->id}", ['amountCents' => 100000, 'date' => Manila::today(), 'method' => 'gcash', 'receipt' => ['name' => 'or.jpg', 'sizeBytes' => 2000, 'mimeType' => 'image/jpeg']])
            ->assertCreated()->assertJsonPath('data.verified', false)->assertJsonPath('data.receiptName', 'or.jpg')->json('data.id');
        $this->getJson('/api/v1/payments?status=partial')->assertJsonPath('meta.total', 1);

        $this->postJson("/api/v1/payments/installments/{$past->id}/payments/{$pay}/verify")->assertNoContent();
        $this->getJson('/api/v1/payments/summary')->assertJsonPath('data.collectedThisMonthCents', 100000);
        $this->deleteJson("/api/v1/payments/installments/{$past->id}/payments/{$pay}")->assertStatus(409)->assertJsonPath('rule', 'BR-PRM-04');

        $p2 = $this->postJson("/api/v1/payments/installments/{$past->id}", ['amountCents' => 200000, 'date' => Manila::today(), 'method' => 'gcash'])->json('data.id');
        $this->getJson('/api/v1/payments?status=pending_verification')->assertJsonPath('meta.total', 1);
        $this->deleteJson("/api/v1/payments/installments/{$past->id}/payments/{$p2}")->assertNoContent();
    }

    public function test_policies_and_payments_are_isolated_per_advisor(): void
    {
        $a = User::factory()->create();
        $b = User::factory()->create();
        $this->actingAs($a);
        $ca = $this->client($a);
        $id = $this->postJson('/api/v1/policies', $this->policy($ca))->json('data.id');
        $inst = Installment::where('policy_id', $id)->first();

        $this->actingAs($b);
        $cb = $this->client($b);
        $this->getJson('/api/v1/policies')->assertJsonPath('meta.total', 0);
        $this->getJson("/api/v1/policies/{$id}")->assertNotFound();
        $this->postJson("/api/v1/policies/{$id}/status", ['status' => 'cancelled', 'reason' => 'hostile'])->assertNotFound();
        $this->getJson('/api/v1/payments')->assertJsonPath('meta.total', 0);
        $this->postJson("/api/v1/payments/installments/{$inst->id}", ['amountCents' => 100, 'date' => Manila::today(), 'method' => 'gcash'])->assertNotFound();
        // B cannot register a policy on A's client, but may reuse the same policy number for their own client
        $this->postJson('/api/v1/policies', $this->policy($ca, ['policyNumber' => 'PL-9999']))->assertStatus(422)->assertJsonValidationErrors(['ownerId']);
        $this->postJson('/api/v1/policies', $this->policy($cb))->assertCreated();
    }

    public function test_policy_information_report_fields_riders_funds_and_beneficiary_designations(): void
    {
        $this->actingAs($u = User::factory()->create());
        $c = $this->client($u);
        $report = [
            'planCode' => 'plpp', 'effectiveDate' => '2021-06-10', 'branchName' => 'Sample Branch Inc.', 'currency' => 'PHP',
            'premiumStatus' => 'premium_paying', 'nonForfeitureStatus' => 'N/A', 'dividendOption' => 'N/A', 'accumulatedDividendCents' => 0,
            'netCashValueCents' => 0, 'paidToDate' => '2026-10-21', 'singlePremiumCents' => 0, 'valuesAsOf' => '2026-11-27', 'paymentMethod' => 'token_payment',
            'riders' => [
                ['code' => 'pptd', 'description' => 'Total & Permanent Disability', 'sumAssuredCents' => 100000000, 'contractStatus' => 'in_force', 'premiumStatus' => 'premium_paying'],
                ['code' => 'ppad', 'description' => 'Accidental Death & Disablement', 'sumAssuredCents' => 100000000, 'contractStatus' => 'in_force', 'premiumStatus' => 'premium_paying'],
            ],
            'funds' => [
                ['fundName' => 'Sample Equity Fund', 'unitBalance' => 1000.5, 'unitPrice' => 1.57, 'priceDate' => '2026-11-26', 'fundValueCents' => 157100],
                ['fundName' => 'Sample Managed Fund', 'unitBalance' => 100, 'unitPrice' => 3.36, 'priceDate' => '2026-11-26'],
            ],
            'beneficiaries' => [
                ['name' => 'Ana Lim', 'relationship' => 'sibling', 'birthDate' => '1998-10-20', 'percent' => 60, 'designation' => 'primary', 'irrevocable' => false],
                ['name' => 'Ben Lim', 'relationship' => 'parent', 'birthDate' => '1959-01-04', 'percent' => 40, 'designation' => 'primary', 'irrevocable' => true],
                ['name' => 'Cara Lim', 'relationship' => 'sibling', 'percent' => 100, 'designation' => 'secondary'],
            ],
        ];
        $id = $this->postJson('/api/v1/policies', $this->policy($c, $report))->assertCreated()->json('data.id');
        $this->getJson("/api/v1/policies/{$id}")->assertOk()
            ->assertJsonPath('data.planCode', 'PLPP')->assertJsonPath('data.branchName', 'Sample Branch Inc.')
            ->assertJsonPath('data.paymentMethod', 'token_payment')->assertJsonPath('data.paidToDate', '2026-10-21')
            ->assertJsonPath('data.valuesAsOf', '2026-11-27')->assertJsonPath('data.premiumStatus', 'premium_paying')
            ->assertJsonCount(2, 'data.riders')->assertJsonPath('data.riders.0.code', 'PPTD')
            ->assertJsonPath('data.funds.1.fundValueCents', 33600)->assertJsonPath('data.fundValueCents', 190700)
            ->assertJsonPath('data.beneficiaries.1.irrevocable', true)->assertJsonPath('data.beneficiaries.2.designation', 'secondary')
            ->assertJsonPath('data.beneficiaries.0.birthDate', '1998-10-20');

        // primary and secondary shares each total 100%
        $bad = $report;
        $bad['beneficiaries'][2]['percent'] = 50;
        $this->putJson("/api/v1/policies/{$id}", $this->policy($c, $bad))->assertStatus(422)->assertJsonValidationErrors(['beneficiaries']);
        $bad = $report;
        $bad['funds'][1] = ['fundName' => 'No value fund'];
        $bad['riders'][0]['description'] = '';
        $bad['premiumStatus'] = 'nope';
        $this->putJson("/api/v1/policies/{$id}", $this->policy($c, $bad))->assertStatus(422)
            ->assertJsonValidationErrors(['funds.1.fundValueCents', 'riders.0.description', 'premiumStatus']);

        // editing replaces riders and funds
        $this->putJson("/api/v1/policies/{$id}", $this->policy($c, array_merge($report, ['riders' => [], 'funds' => []])))->assertOk();
        $this->getJson("/api/v1/policies/{$id}")->assertJsonCount(0, 'data.riders')->assertJsonCount(0, 'data.funds');
    }

    public function test_client_mailing_address_is_kept_separately(): void
    {
        $this->actingAs(User::factory()->create());
        $id = $this->postJson('/api/v1/clients', ['firstName' => 'Rosa', 'lastName' => 'Lim', 'phone' => '0917 222 3333', 'email' => '', 'birthDate' => '1990-01-01', 'status' => 'active',
            'address' => ['line1' => 'Sample Rd', 'city' => 'Tagbilaran', 'province' => 'Bohol'], 'mailingAddress' => ['line1' => 'PO Box 12', 'city' => 'Cebu City', 'zip' => '6000']])->assertCreated()->json('data.id');
        $this->getJson("/api/v1/clients/{$id}")->assertJsonPath('data.mailingAddress.line1', 'PO Box 12')->assertJsonPath('data.address.city', 'Tagbilaran');
        $this->postJson('/api/v1/clients', ['firstName' => 'Xavi', 'lastName' => 'Yap', 'phone' => '0917 222 4444', 'email' => '', 'status' => 'prospect', 'mailingAddress' => ['zip' => '12']])
            ->assertStatus(422)->assertJsonValidationErrors(['mailingAddress.zip']);
    }
}
