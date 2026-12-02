<?php

namespace Tests\Feature\Api;

use App\Models\Policy;
use App\Models\User;
use App\Support\Premiums;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** The advisor's 2026-12-02 list: fully paid / single pay premiums, the Calendly link, and moving old records over. */
class ServicingChangesTest extends TestCase
{
    use RefreshDatabase;

    private function payload(string $clientId, array $over = []): array
    {
        return array_merge([
            'ownerId' => $clientId, 'policyNumber' => 'PL-900', 'productName' => 'Sample Plan', 'productType' => 'life', 'status' => 'in_force',
            'issueDate' => '2026-01-10', 'premiumCents' => 300000, 'mode' => 'monthly', 'paymentMethod' => 'gcash',
            'insured' => ['name' => 'Rosa Lim', 'relationship' => 'self'], 'beneficiaries' => [],
        ], $over);
    }

    public function test_fully_paid_and_single_pay_policies_are_never_anticipated_lapses(): void
    {
        $this->travelTo(Carbon::parse('2026-11-01 09:00', 'Asia/Manila'));
        $this->actingAs($u = User::factory()->create());
        $c = $u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => 'active', 'birth_date' => '1980-01-01']);
        $id = $this->postJson('/api/v1/policies', $this->payload((string) $c->id))->assertCreated()->json('data.id');

        // Unpaid for weeks: an anticipated lapse.
        $this->travelTo(Carbon::parse('2026-11-25 09:00', 'Asia/Manila'));
        $this->getJson('/api/v1/lapses')->assertJsonCount(1, 'data');

        // Marked fully paid: off the list, and no new premiums are scheduled.
        $this->putJson("/api/v1/policies/{$id}", $this->payload((string) $c->id, ['premiumStatus' => 'fully_paid']))->assertOk();
        $this->getJson('/api/v1/lapses')->assertJsonCount(0, 'data');
        $this->assertSame(0, Policy::find($id)->installments()->count());
        $this->getJson('/api/v1/dashboard/summary')->assertOk();

        // Single Pay Premium is a billing frequency of its own, with no premiums after the first.
        $single = $this->postJson('/api/v1/policies', $this->payload((string) $c->id, ['policyNumber' => 'PL-901', 'mode' => 'single', 'issueDate' => '2026-09-01']))
            ->assertCreated()->json('data.id');
        $this->getJson("/api/v1/policies/{$single}")->assertJsonPath('data.mode', 'single');
        $this->assertSame(30000, Premiums::annual(300000, 'single')); // APE: 10% of the single premium
        $this->assertSame(0, Policy::find($single)->installments()->count());
        $this->getJson('/api/v1/lapses')->assertJsonCount(0, 'data');
        $this->postJson('/api/v1/policies', $this->payload((string) $c->id, ['policyNumber' => 'PL-902', 'mode' => 'weekly']))
            ->assertStatus(422)->assertJsonPath('errors.mode.0', 'Choose the billing frequency.');
    }

    public function test_calendly_link_is_saved_with_the_profile(): void
    {
        $this->actingAs(User::factory()->create());
        $base = ['name' => 'Danina Matulac', 'email' => 'danina@example.com', 'phone' => '0917 000 1111', 'agency' => 'Agency'];
        $this->putJson('/api/v1/settings/profile', $base + ['calendlyUrl' => 'https://example.com/book'])->assertStatus(422)->assertJsonValidationErrors(['calendlyUrl']);
        $this->putJson('/api/v1/settings/profile', $base + ['calendlyUrl' => 'https://calendly.com/danina/30min'])->assertNoContent();
        $this->getJson('/api/v1/settings')->assertJsonPath('data.profile.calendlyUrl', 'https://calendly.com/danina/30min');
        $this->putJson('/api/v1/settings/profile', $base + ['calendlyUrl' => ''])->assertNoContent();
        $this->getJson('/api/v1/settings')->assertJsonMissingPath('data.profile.calendlyUrl');
    }

    /** The migration copies the old Policy Delivery and Policy Review records (it never deletes them). */
    public function test_the_migration_moves_deliveries_and_reviews_over(): void
    {
        $migration = require database_path('migrations/2026_12_02_100000_servicing_stages_and_appointment_status.php');
        $migration->down();

        $u = User::factory()->create();
        $c = $u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => 'active', 'birth_date' => '1980-01-01']);
        $now = now();
        $pid = DB::table('policies')->insertGetId(['user_id' => $u->id, 'client_id' => $c->id, 'policy_number' => 'PL-OLD', 'product_name' => 'Sample Plan', 'product_type' => 'life',
            'status' => 'in_force', 'issue_date' => '2025-01-01', 'premium_cents' => 100000, 'mode' => 'annual', 'payment_method' => 'gcash', 'insured_name' => 'Rosa Lim', 'created_at' => $now, 'updated_at' => $now]);
        $did = DB::table('policy_deliveries')->insertGetId(['policy_id' => $pid, 'status' => 'signed_returned', 'method' => 'courier', 'delivered_date' => '2025-01-20', 'created_at' => $now, 'updated_at' => $now]);
        DB::table('documents')->insert(['user_id' => $u->id, 'documentable_type' => 'App\\Models\\PolicyDelivery', 'documentable_id' => $did, 'original_name' => 'ack.pdf', 'stored_path' => 'documents/ack.pdf', 'category' => 'other',
            'size_bytes' => 10, 'mime_type' => 'application/pdf', 'created_at' => $now, 'updated_at' => $now]);
        DB::table('policy_reviews')->insert(['policy_id' => $pid, 'due_date' => '2026-01-01', 'status' => 'completed', 'completed_date' => '2026-01-05', 'outcome' => 'Coverage adequate', 'created_at' => $now, 'updated_at' => $now]);
        DB::table('policy_reviews')->insert(['policy_id' => $pid, 'due_date' => '2027-01-01', 'status' => 'scheduled', 'scheduled_date' => '2026-12-28', 'created_at' => $now, 'updated_at' => $now]);
        DB::table('after_sales')->insert(['user_id' => $u->id, 'client_id' => $c->id, 'type' => 'service_request', 'status' => 'open', 'due_date' => '2026-12-01', 'created_at' => $now, 'updated_at' => $now]);
        DB::table('appointments')->insert(['user_id' => $u->id, 'client_id' => $c->id, 'type' => 'Meeting', 'title' => 'Done meeting', 'date' => '2026-11-01', 'completed_at' => $now, 'created_at' => $now, 'updated_at' => $now]);

        $migration->up();

        $this->assertSame(1, DB::table('policy_deliveries')->count()); // kept
        $this->assertSame(2, DB::table('policy_reviews')->count());
        $after = DB::table('after_sales')->orderBy('id')->get(['type', 'stage', 'status', 'completed_date'])->map(fn ($r) => (array) $r)->all();
        $this->assertSame([
            ['type' => 'policy_delivery', 'stage' => 'pending', 'status' => 'open', 'completed_date' => null],        // was a service request
            ['type' => 'policy_delivery', 'stage' => 'completed', 'status' => 'done', 'completed_date' => '2025-01-20'], // the signed delivery
        ], $after);
        $doc = DB::table('documents')->first();
        $this->assertSame(['App\\Models\\Policy', $pid, 'signed_acknowledgement'], [$doc->documentable_type, (int) $doc->documentable_id, $doc->category]);

        $appts = DB::table('appointments')->orderBy('id')->get(['type', 'title', 'date', 'status', 'detail'])->map(fn ($r) => [$r->type, $r->title, substr((string) $r->date, 0, 10), $r->status, $r->detail])->all();
        $this->assertSame([
            ['Meeting', 'Done meeting', '2026-11-01', 'done', null],
            ['Policy Review', 'Policy review · PL-OLD', '2026-01-01', 'done', 'Coverage adequate'],
            ['Policy Review', 'Policy review · PL-OLD', '2026-12-28', 'scheduled', null],
        ], $appts);
    }
}
