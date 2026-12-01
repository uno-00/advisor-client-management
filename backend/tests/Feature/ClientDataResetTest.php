<?php

namespace Tests\Feature;

use App\Models\AuditLog;
use App\Models\Client;
use App\Models\Document;
use App\Models\EmailTemplate;
use App\Models\Installment;
use App\Models\Policy;
use App\Models\User;
use App\Services\ClientDataReset;
use App\Services\DatabaseBackup;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** php artisan data:clear-clients — a fresh start before importing the real clients. */
class ClientDataResetTest extends TestCase
{
    use RefreshDatabase;

    private const PDF = "%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n";

    private User $u;

    private function book(): void
    {
        Storage::fake('local');
        $this->actingAs($this->u = User::factory()->create(['name' => 'Ana Reyes']));
        $c = $this->u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => 'active', 'birth_date' => '1980-01-01', 'client_since' => '2024-01-01', 'email' => 'rosa@example.com']);
        $this->postJson('/api/v1/policies', [
            'ownerId' => (string) $c->id, 'policyNumber' => 'PL-7001', 'productName' => 'PRULife Plan', 'productType' => 'life',
            'status' => 'in_force', 'issueDate' => '2021-06-10', 'premiumCents' => 250000, 'mode' => 'monthly', 'paymentMethod' => 'auto_debit',
            'insured' => ['name' => 'Rosa Lim', 'relationship' => 'self'], 'beneficiaries' => [['name' => 'Ana Lim', 'relationship' => 'child', 'percent' => 100]],
        ])->assertCreated();
        $this->postJson("/api/v1/clients/{$c->id}/documents", ['name' => 'id.pdf', 'category' => 'id', 'sizeBytes' => strlen(self::PDF), 'mimeType' => 'application/pdf', 'content' => 'data:application/pdf;base64,'.base64_encode(self::PDF)])->assertCreated();
        $this->postJson("/api/v1/clients/{$c->id}/notes", ['body' => 'Prefers calls after 6 PM'])->assertCreated();
        $this->postJson('/api/v1/email/drafts', ['clientIds' => [(string) $c->id], 'subject' => 'Hello', 'body' => 'Hi Rosa'])->assertCreated();
        $this->postJson('/api/v1/email/templates', ['name' => 'My greeting', 'category' => 'general', 'subject' => 'Hi', 'body' => 'Hello {{first_name}}'])->assertSuccessful();
        $this->putJson('/api/v1/settings/target', ['monthlyApeCents' => 5000000])->assertSuccessful();
        $this->mock(DatabaseBackup::class)->shouldReceive('create')->andReturn('advisordesk-test.zip');
    }

    public function test_it_asks_first_and_cancelling_changes_nothing(): void
    {
        $this->book();
        $this->artisan('data:clear-clients')
            ->expectsOutputToContain('Clients and prospects')
            ->expectsQuestion('Type DELETE to continue', 'no')
            ->expectsOutput('Cancelled. Nothing was changed.')
            ->assertExitCode(1);
        $this->assertSame(1, Client::count());
        $this->assertSame(1, Policy::count());
        $this->assertCount(1, Storage::disk('local')->allFiles('documents'));
    }

    public function test_it_deletes_every_client_record_and_file_but_keeps_the_account_and_settings(): void
    {
        $this->book();
        $settings = $this->u->settingsOrDefault()->fresh()->toArray();
        $this->assertGreaterThan(0, Installment::count());
        $this->assertGreaterThan(0, DB::table('activities')->count());

        $this->artisan('data:clear-clients')
            ->expectsQuestion('Type DELETE to continue', 'DELETE')
            ->expectsOutput('Backup saved: advisordesk-test.zip')
            ->assertExitCode(0);

        foreach (array_keys(ClientDataReset::TABLES) as $t) {
            if (Schema::hasTable($t)) {
                $this->assertSame(0, DB::table($t)->count(), "{$t} should be empty");
            }
        }
        $this->assertSame([], Storage::disk('local')->allFiles('documents'));
        $this->assertSame(0, Document::count());

        // Kept: the advisor, their settings and templates; the clearing is in the audit log.
        $this->assertSame(1, User::count());
        $this->assertSame($settings, $this->u->settingsOrDefault()->fresh()->toArray());
        $this->assertTrue(EmailTemplate::where('name', 'My greeting')->exists());
        $this->assertTrue(AuditLog::where('action', 'Cleared all client data')->exists());

        // The app works on the empty book, and new clients can be added again.
        $this->getJson('/api/v1/dashboard/summary')->assertOk();
        $this->getJson('/api/v1/clients')->assertOk()->assertJsonCount(0, 'data');
        $this->postJson('/api/v1/clients/quick', ['fullName' => 'Ben Cruz', 'status' => 'prospect', 'phone' => '09171234567'])->assertSuccessful();

        // Running it again: nothing to delete.
        $this->artisan('data:clear-clients --force')->expectsOutputToContain('Saving a backup first')->assertExitCode(0);
    }
}
