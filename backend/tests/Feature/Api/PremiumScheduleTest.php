<?php

namespace Tests\Feature\Api;

use App\Models\Installment;
use App\Models\Policy;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/**
 * Rolling premium schedule (advisor's rule): one upcoming installment; an unpaid one stays as overdue and the next
 * one is added after it. Nothing before the schedule started is back-filled.
 */
class PremiumScheduleTest extends TestCase
{
    use RefreshDatabase;

    private function schedule(string $policyId): array
    {
        return collect($this->getJson("/api/v1/policies/{$policyId}")->assertOk()->json('data.installments'))
            ->sortBy('dueDate')->map(fn ($i) => [$i['installmentNo'], $i['dueDate'], $i['status']])->values()->all();
    }

    /** The advisor's example: due Nov 28; still unpaid on Nov 29 → the next one is added; paid Dec 11 → it settles Nov 28. */
    public function test_late_payment_settles_the_oldest_unpaid_installment(): void
    {
        $this->travelTo(Carbon::parse('2026-11-28 09:00', 'Asia/Manila'));
        $this->actingAs($u = User::factory()->create());
        $c = $u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => 'active', 'birth_date' => '1980-01-01']);
        $id = $this->postJson('/api/v1/policies', [
            'ownerId' => (string) $c->id, 'policyNumber' => 'PL-LATE', 'productName' => 'Sample Plan', 'productType' => 'life', 'status' => 'in_force',
            'issueDate' => '2026-07-28', 'premiumCents' => 350000, 'mode' => 'monthly', 'paymentMethod' => 'gcash',
            'insured' => ['name' => 'Rosa Lim', 'relationship' => 'self'], 'beneficiaries' => [],
        ])->json('data.id');
        $this->assertSame([[5, '2026-11-28', 'not_yet_due']], $this->schedule($id)); // due today: no extra row yet

        $this->travelTo(Carbon::parse('2026-11-29 09:00', 'Asia/Manila'));
        $this->assertSame([[5, '2026-11-28', 'overdue'], [6, '2026-12-28', 'not_yet_due']], $this->schedule($id));

        // Paid on Dec 11, but entered on the Dec 28 row by mistake: it still goes to Nov 28.
        $this->travelTo(Carbon::parse('2026-12-11 09:00', 'Asia/Manila'));
        $dec = Installment::where('policy_id', $id)->where('installment_no', 6)->first();
        $this->postJson("/api/v1/payments/installments/{$dec->id}", ['amountCents' => 350000, 'date' => '2026-12-11', 'method' => 'gcash'])->assertCreated();
        $this->assertSame([[5, '2026-11-28', 'pending_verification'], [6, '2026-12-28', 'not_yet_due']], $this->schedule($id));
    }

    public function test_one_upcoming_installment_and_unpaid_ones_stay_while_the_next_is_added(): void
    {
        $this->travelTo(Carbon::parse('2026-11-28 09:00', 'Asia/Manila'));
        $this->actingAs($u = User::factory()->create());
        $c = $u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => 'active', 'birth_date' => '1980-01-01']);
        $id = $this->postJson('/api/v1/policies', [
            'ownerId' => (string) $c->id, 'policyNumber' => 'PL-ROLL', 'productName' => 'Sample Plan', 'productType' => 'life', 'status' => 'in_force',
            'issueDate' => '2026-07-28', 'premiumCents' => 350000, 'mode' => 'monthly', 'paymentMethod' => 'gcash',
            'insured' => ['name' => 'Rosa Lim', 'relationship' => 'self'], 'beneficiaries' => [],
        ])->assertCreated()->json('data.id');

        // Only the one upcoming installment; Jul–Oct (#1–#4) are not back-filled as overdue.
        $this->assertSame([[5, '2026-11-28', 'not_yet_due']], $this->schedule($id));

        // A month later, #5 is still unpaid: it stays (overdue) and the next ones are added.
        $this->travelTo(Carbon::parse('2026-12-10 09:00', 'Asia/Manila'));
        $this->assertSame([[5, '2026-11-28', 'overdue'], [6, '2026-12-28', 'not_yet_due']], $this->schedule($id));

        // Paying #5 does not remove it; the schedule still shows one upcoming installment.
        $inst5 = Installment::where('policy_id', $id)->where('installment_no', 5)->first();
        $this->postJson("/api/v1/payments/installments/{$inst5->id}", ['amountCents' => 350000, 'date' => '2026-12-10', 'method' => 'gcash'])->assertCreated();
        $this->assertSame([[5, '2026-11-28', 'pending_verification'], [6, '2026-12-28', 'not_yet_due']], $this->schedule($id));

        // Loading the dashboard (or any list) keeps every policy current too.
        $this->travelTo(Carbon::parse('2027-01-05 09:00', 'Asia/Manila'));
        $this->getJson('/api/v1/dashboard/summary')->assertJsonPath('data.overduePayments.count', 1);
        $this->assertSame(7, Installment::where('policy_id', $id)->max('installment_no'));
    }

    public function test_lapsed_policies_get_no_new_installments(): void
    {
        $this->travelTo(Carbon::parse('2026-11-28 09:00', 'Asia/Manila'));
        $this->actingAs($u = User::factory()->create());
        $c = $u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => 'active', 'birth_date' => '1980-01-01']);
        $id = $this->postJson('/api/v1/policies', [
            'ownerId' => (string) $c->id, 'policyNumber' => 'PL-LAPSE', 'productName' => 'Sample Plan', 'productType' => 'life', 'status' => 'in_force',
            'issueDate' => '2026-07-28', 'premiumCents' => 350000, 'mode' => 'quarterly', 'paymentMethod' => 'gcash',
            'insured' => ['name' => 'Rosa Lim', 'relationship' => 'self'], 'beneficiaries' => [],
        ])->json('data.id');
        $this->postJson("/api/v1/policies/{$id}/status", ['status' => 'lapsed', 'reason' => 'Unpaid premiums', 'confirmed' => true])->assertOk();

        $this->travelTo(Carbon::parse('2027-06-01 09:00', 'Asia/Manila'));
        $this->getJson('/api/v1/policies')->assertOk();
        $this->assertSame(1, Installment::where('policy_id', $id)->count());
    }

    public function test_extra_future_installments_from_the_old_rule_are_removed_unless_something_is_recorded(): void
    {
        $this->travelTo(Carbon::parse('2026-11-28 09:00', 'Asia/Manila'));
        $this->actingAs($u = User::factory()->create());
        $c = $u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => 'active', 'birth_date' => '1980-01-01', 'email' => 'rosa@example.com']);
        $id = $this->postJson('/api/v1/policies', [
            'ownerId' => (string) $c->id, 'policyNumber' => 'PL-OLD', 'productName' => 'Sample Plan', 'productType' => 'life', 'status' => 'in_force',
            'issueDate' => '2026-07-28', 'premiumCents' => 350000, 'mode' => 'monthly', 'paymentMethod' => 'gcash',
            'insured' => ['name' => 'Rosa Lim', 'relationship' => 'self'], 'beneficiaries' => [],
        ])->json('data.id');
        $policy = Policy::find($id);
        // rows the old 60-day rule made
        $six = $policy->installments()->create(['installment_no' => 6, 'due_date' => '2026-12-28', 'amount_cents' => 350000]);
        $seven = $policy->installments()->create(['installment_no' => 7, 'due_date' => '2027-01-28', 'amount_cents' => 350000]);
        $this->postJson("/api/v1/email/reminders/{$seven->id}")->assertOk(); // something recorded on #7

        $this->assertSame([[5, '2026-11-28', 'not_yet_due'], [7, '2027-01-28', 'not_yet_due']], $this->schedule($id));
        $this->assertNull(Installment::find($six->id));
    }
}
