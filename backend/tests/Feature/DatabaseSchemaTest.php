<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\Policy;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

/**
 * The migrations create the planned schema (docs/backend/01-DATABASE-ARCHITECTURE.md) with working keys,
 * cascades and encryption. Runs on a temporary in-memory database, never on MySQL.
 */
class DatabaseSchemaTest extends TestCase
{
    use RefreshDatabase;

    private const TABLES = [
        'users', 'advisor_settings', 'clients', 'client_tags', 'dependents', 'client_notes', 'policies',
        'policy_beneficiaries', 'policy_events', 'installments', 'payments', 'lapse_follow_ups', 'policy_reviews',
        'policy_deliveries', 'after_sales', 'new_business_cases', 'new_business_requirements', 'opportunities',
        'tasks', 'appointments', 'email_templates', 'email_messages', 'client_updates', 'client_update_recipients',
        'documents', 'import_jobs', 'backups', 'activities', 'audit_logs', 'notifications', 'sessions',
        'password_reset_tokens', 'personal_access_tokens', 'cache', 'jobs', 'failed_jobs',
    ];

    public function test_every_planned_table_exists(): void
    {
        foreach (self::TABLES as $table) {
            $this->assertTrue(Schema::hasTable($table), "Missing table: {$table}");
        }
    }

    public function test_key_columns_match_the_frontend_fields(): void
    {
        $this->assertTrue(Schema::hasColumns('users', ['role', 'agent_code', 'phone', 'agency', 'license_no', 'is_active', 'last_login_at']));
        $this->assertTrue(Schema::hasColumns('clients', ['first_name', 'middle_name', 'last_name', 'suffix', 'sex', 'civil_status', 'birth_date', 'email', 'phone', 'address_line1', 'city', 'province', 'zip', 'occupation', 'employer', 'income_band', 'status', 'source', 'client_since', 'last_contacted_at', 'archived_at']));
        $this->assertTrue(Schema::hasColumns('policies', ['policy_number', 'product_name', 'product_type', 'status', 'issue_date', 'premium_cents', 'mode', 'payment_method', 'sum_assured_cents', 'insured_name', 'insured_relationship', 'insured_birth_date']));
        $this->assertTrue(Schema::hasColumns('payments', ['paid_on', 'amount_cents', 'method', 'reference', 'verified_at', 'verified_by']));
        $this->assertTrue(Schema::hasColumns('new_business_requirements', ['key', 'label', 'required', 'received']));
        $this->assertTrue(Schema::hasColumns('email_messages', ['status', 'kind', 'source', 'related_key', 'scheduled_for', 'approved_at', 'sent_at', 'rejected_reason']));
        $this->assertTrue(Schema::hasColumns('tasks', ['contact_name', 'due_time', 'priority', 'category']));
        $this->assertTrue(Schema::hasColumns('advisor_settings', ['monthly_ape_target_cents', 'lapse_threshold_days', 'reminder_rules']));
    }

    private function client(User $user): Client
    {
        return $user->clients()->create(['first_name' => 'Maria', 'last_name' => 'Santos', 'status' => 'active', 'client_since' => '2019-06-14']);
    }

    private function policy(User $user, Client $client, string $number = 'PL-1001'): Policy
    {
        return $user->policies()->create([
            'client_id' => $client->id, 'policy_number' => $number, 'product_name' => 'Whole Life Protect', 'product_type' => 'life',
            'issue_date' => '2019-06-14', 'premium_cents' => 250000, 'mode' => 'monthly', 'payment_method' => 'auto_debit', 'insured_name' => 'Maria Santos',
        ]);
    }

    public function test_sensitive_client_fields_are_encrypted_at_rest(): void
    {
        $user = User::factory()->create();
        $client = $this->client($user);
        $client->forceFill(['income_band' => '50k_100k'])->save();
        $client->notes()->create(['body' => 'Has a heart condition; prefers evening calls.']);

        $rawIncome = DB::table('clients')->where('id', $client->id)->value('income_band');
        $rawNote = DB::table('client_notes')->where('client_id', $client->id)->value('body');
        $this->assertNotSame('50k_100k', $rawIncome);
        $this->assertStringNotContainsString('heart', $rawNote);
        $this->assertSame('50k_100k', $client->fresh()->income_band);
        $this->assertSame('Has a heart condition; prefers evening calls.', $client->notes()->first()->body);
        $this->assertArrayNotHasKey('income_band', $client->fresh()->toArray()); // hidden from serialization
    }

    public function test_policy_numbers_are_unique_per_advisor(): void
    {
        $user = User::factory()->create();
        $client = $this->client($user);
        $this->policy($user, $client, 'PL-1001');

        $this->expectException(QueryException::class);
        $this->policy($user, $client, 'PL-1001');
    }

    public function test_the_same_policy_number_is_allowed_for_a_different_advisor(): void
    {
        $a = User::factory()->create();
        $b = User::factory()->create();
        $this->policy($a, $this->client($a), 'PL-1001');
        $this->policy($b, $this->client($b), 'PL-1001');
        $this->assertSame(2, Policy::where('policy_number', 'PL-1001')->count());
    }

    public function test_a_client_with_policies_cannot_be_hard_deleted(): void
    {
        $user = User::factory()->create();
        $client = $this->client($user);
        $this->policy($user, $client);

        $this->expectException(QueryException::class);
        $client->delete();
    }

    public function test_deleting_a_client_without_policies_removes_their_tags_notes_and_dependents(): void
    {
        $user = User::factory()->create();
        $client = $this->client($user);
        $client->tags()->create(['tag' => 'VIP']);
        $client->notes()->create(['body' => 'note']);
        $client->dependents()->create(['name' => 'Jose Santos', 'relationship' => 'spouse', 'is_beneficiary' => true, 'percent' => 100]);

        $client->delete();
        $this->assertSame(0, DB::table('client_tags')->count() + DB::table('client_notes')->count() + DB::table('dependents')->count());
    }

    public function test_policy_children_follow_the_policy(): void
    {
        $user = User::factory()->create();
        $policy = $this->policy($user, $this->client($user));
        $installment = $policy->installments()->create(['installment_no' => 1, 'due_date' => '2026-12-01', 'amount_cents' => 250000]);
        $installment->payments()->create(['paid_on' => '2026-11-28', 'amount_cents' => 250000, 'method' => 'gcash']);
        $policy->beneficiaries()->create(['name' => 'Jose Santos', 'relationship' => 'spouse', 'percent' => 100]);
        $policy->events()->create(['kind' => 'created', 'message' => 'Policy registered']);

        $this->assertSame(1, $policy->installments()->count());
        $this->assertSame(250000, $installment->payments()->first()->amount_cents);
        $this->assertFalse($installment->payments()->first()->isVerified());
        $this->assertTrue($policy->isActive());
    }

    public function test_new_advisors_get_the_confirmed_default_settings(): void
    {
        $settings = User::factory()->create()->settingsOrDefault();

        $this->assertSame(5, $settings->lapse_threshold_days);
        $this->assertSame([30, 15, 7, 0], $settings->reminder_rules['premiumReminders']['days']);
    }
}
