<?php

namespace Tests\Feature\Api;

use App\Models\Client;
use App\Models\User;
use App\Support\Manila;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class WorkspaceApiTest extends TestCase
{
    use RefreshDatabase;

    private Client $client;

    private string $policyId;

    private function seedAdvisor(): User
    {
        $u = User::factory()->create(['name' => 'Danina Roselle Matulac']);
        $this->actingAs($u);
        $this->client = $u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => 'active', 'birth_date' => '1980-02-02', 'email' => 'rosa@example.com', 'client_since' => '2024-01-01']);
        $this->policyId = $this->postJson('/api/v1/policies', [
            'ownerId' => (string) $this->client->id, 'policyNumber' => 'PL-500', 'productName' => 'PRULife', 'productType' => 'life', 'status' => 'in_force',
            'issueDate' => Manila::addDays(Manila::today(), -30), 'premiumCents' => 200000, 'mode' => 'monthly', 'paymentMethod' => 'gcash',
            'insured' => ['name' => 'Rosa Lim', 'relationship' => 'self'], 'beneficiaries' => [],
        ])->assertCreated()->json('data.id');

        return $u;
    }

    public function test_reviews_deliveries_and_after_sales(): void
    {
        $this->seedAdvisor();
        $rv = $this->postJson('/api/v1/reviews', ['policyId' => $this->policyId, 'dueDate' => Manila::addDays(Manila::today(), 10)])->assertCreated()->json('data.id');
        $this->postJson('/api/v1/reviews', ['policyId' => $this->policyId, 'dueDate' => Manila::today()])->assertStatus(422)->assertJsonValidationErrors(['policyId']);
        $this->postJson("/api/v1/reviews/{$rv}/schedule", ['date' => Manila::addDays(Manila::today(), 2)])->assertNoContent();
        $this->postJson("/api/v1/reviews/{$rv}/complete", ['outcome' => 'ok'])->assertStatus(422);
        $this->postJson("/api/v1/reviews/{$rv}/complete", ['outcome' => 'Coverage adequate', 'notes' => 'Fine'])->assertNoContent();
        $this->getJson('/api/v1/reviews?status=completed')->assertJsonPath('data.0.outcome', 'Coverage adequate')->assertJsonPath('data.0.policyNumber', 'PL-500');
        $this->postJson("/api/v1/reviews/{$rv}/skip", ['reason' => 'Client away'])->assertStatus(409)->assertJsonPath('rule', 'BR-REV-01');
        $this->postJson("/api/v1/reviews/{$rv}/reopen")->assertNoContent();

        // a delivery record is opened automatically for the in-force policy
        $dl = $this->getJson('/api/v1/deliveries')->assertJsonCount(1, 'data')->assertJsonPath('data.0.status', 'for_delivery')->json('data.0.id');
        $this->postJson("/api/v1/deliveries/{$dl}/signed", ['name' => 'ack.pdf', 'sizeBytes' => 100, 'mimeType' => 'application/pdf'])->assertStatus(409)->assertJsonPath('rule', 'BR-DLV-02');
        $this->postJson("/api/v1/deliveries/{$dl}/schedule", ['date' => Manila::addDays(Manila::today(), 1), 'method' => 'courier'])->assertNoContent();
        $this->postJson("/api/v1/deliveries/{$dl}/delivered", ['date' => Manila::addDays(Manila::today(), 1)])->assertStatus(422);
        $this->postJson("/api/v1/deliveries/{$dl}/delivered", ['date' => Manila::today()])->assertNoContent();
        $this->postJson("/api/v1/deliveries/{$dl}/signed", ['name' => 'ack.pdf', 'sizeBytes' => 100, 'mimeType' => 'application/pdf'])->assertNoContent();
        $this->getJson('/api/v1/deliveries')->assertJsonPath('data.0.status', 'signed_returned')->assertJsonPath('data.0.signedDocumentName', 'ack.pdf');

        $as = $this->postJson('/api/v1/after-sales', ['clientId' => (string) $this->client->id, 'policyId' => $this->policyId, 'type' => 'customer_info_update', 'dueDate' => Manila::addDays(Manila::today(), -1)])->assertCreated()->json('data.id');
        $this->getJson('/api/v1/after-sales?status=overdue')->assertJsonCount(1, 'data')->assertJsonPath('data.0.type', 'customer_info_update');
        $this->postJson("/api/v1/after-sales/{$as}/complete", ['notes' => 'Updated address'])->assertNoContent();
        $this->postJson("/api/v1/after-sales/{$as}/complete")->assertStatus(409);
        $this->postJson("/api/v1/after-sales/{$as}/reopen")->assertNoContent();
        $this->deleteJson("/api/v1/after-sales/{$as}")->assertNoContent();
    }

    public function test_new_business_with_conditional_medical_exam_and_pipeline(): void
    {
        $this->seedAdvisor();
        $nb = $this->postJson('/api/v1/new-business', ['clientId' => (string) $this->client->id, 'productName' => 'PRUHealth', 'productType' => 'health', 'apeCents' => 3000000])->assertCreated()->json('data.id');
        $row = $this->getJson('/api/v1/new-business')->assertJsonPath('data.0.neededCount', 3)->json('data.0');
        $medical = collect($row['requirements'])->firstWhere('key', 'medical');
        $this->assertFalse($medical['required']);
        $this->assertNull(collect($row['requirements'])->firstWhere('key', 'proof_of_income'));

        $this->postJson("/api/v1/new-business/{$nb}/requirements/{$medical['id']}/toggle")->assertStatus(409)->assertJsonPath('rule', 'BR-NB-04');
        $this->postJson("/api/v1/new-business/{$nb}/stage", ['stage' => 'approved'])->assertStatus(409)->assertJsonPath('rule', 'BR-NB-02');
        foreach ($row['requirements'] as $r) {
            if ($r['required']) {
                $this->postJson("/api/v1/new-business/{$nb}/requirements/{$r['id']}/toggle")->assertNoContent();
            }
        }
        $this->postJson("/api/v1/new-business/{$nb}/medical", ['required' => true])->assertNoContent();
        $this->postJson("/api/v1/new-business/{$nb}/stage", ['stage' => 'approved'])->assertStatus(409);
        $this->postJson("/api/v1/new-business/{$nb}/medical", ['required' => false])->assertNoContent();
        $this->postJson("/api/v1/new-business/{$nb}/stage", ['stage' => 'issued'])->assertStatus(409)->assertJsonPath('rule', 'BR-NB-03');
        $this->postJson("/api/v1/new-business/{$nb}/stage", ['stage' => 'approved'])->assertNoContent();
        $this->postJson("/api/v1/new-business/{$nb}/stage", ['stage' => 'submitted'])->assertStatus(409)->assertJsonPath('rule', 'BR-NB-01');
        $this->postJson("/api/v1/new-business/{$nb}/stage", ['stage' => 'issued'])->assertNoContent();

        $this->postJson('/api/v1/pipeline', ['clientId' => (string) $this->client->id, 'title' => 'Education plan', 'expectedPremiumCents' => 5000000, 'stage' => 'closed_lost'])->assertStatus(422)->assertJsonValidationErrors(['stage']);
        $op = $this->postJson('/api/v1/pipeline', ['clientId' => (string) $this->client->id, 'title' => 'Education plan', 'expectedPremiumCents' => 5000000, 'stage' => 'lead'])->assertCreated()->json('data.id');
        $this->postJson("/api/v1/pipeline/{$op}/move", ['stage' => 'closed_lost'])->assertStatus(422)->assertJsonValidationErrors(['reason']);
        $this->postJson("/api/v1/pipeline/{$op}/move", ['stage' => 'presentation'])->assertNoContent();
        $this->getJson('/api/v1/pipeline')->assertJsonPath('data.0.probability', 50)->assertJsonPath('data.0.clientName', 'Rosa Lim');
        $this->getJson('/api/v1/dashboard/panels')->assertJsonPath('data.pipeline.3.count', 1);
        $this->deleteJson("/api/v1/pipeline/{$op}")->assertNoContent();
    }

    public function test_client_updates_store_the_picture_privately_and_need_confirmation(): void
    {
        Storage::fake('local');
        $this->seedAdvisor();
        $png = 'data:image/png;base64,'.base64_encode("\x89PNG\r\n\x1a\n".str_repeat("\0", 64));
        $fake = 'data:image/png;base64,'.base64_encode('<?php echo 1;');

        $this->postJson('/api/v1/client-updates', ['subject' => 'Fund update', 'body' => 'Hi {{first_name}}, {{amount}}', 'recipientIds' => []])->assertStatus(422)->assertJsonValidationErrors(['body']);
        $this->postJson('/api/v1/client-updates', ['subject' => 'Fund update', 'body' => 'Hi', 'image' => ['name' => 'x.png', 'sizeBytes' => 20, 'mimeType' => 'image/png', 'url' => $fake], 'recipientIds' => []])->assertStatus(422)->assertJsonValidationErrors(['image']);
        $u = $this->postJson('/api/v1/client-updates', ['subject' => 'Fund update', 'body' => 'Hi {{first_name}}, your fund grew.', 'image' => ['name' => 'chart.png', 'sizeBytes' => 72, 'mimeType' => 'image/png', 'url' => $png], 'recipientIds' => [(string) $this->client->id]])
            ->assertOk()->assertJsonPath('data.status', 'draft')->assertJsonPath('data.image.name', 'chart.png')->json('data');
        $this->get($u['image']['url'])->assertOk()->assertHeader('Content-Type', 'image/png');

        // editing without changing the picture keeps it
        $this->postJson('/api/v1/client-updates', array_merge($u, ['subject' => 'Fund update (Q4)']))->assertOk()->assertJsonPath('data.image.name', 'chart.png');

        $this->postJson("/api/v1/client-updates/{$u['id']}/send", ['confirmed' => false])->assertStatus(409)->assertJsonPath('rule', 'BR-SAFE-02');
        $this->postJson("/api/v1/client-updates/{$u['id']}/send", ['confirmed' => true])->assertOk()->assertJsonPath('data.status', 'sent');
        $this->deleteJson("/api/v1/client-updates/{$u['id']}")->assertStatus(409);
        $this->getJson('/api/v1/client-updates')->assertJsonCount(1, 'data');

        $this->actingAs(User::factory()->create());
        $this->get($u['image']['url'])->assertNotFound();
        $this->getJson('/api/v1/client-updates')->assertJsonCount(0, 'data');
    }

    public function test_reports_and_settings(): void
    {
        $this->seedAdvisor();
        $this->getJson('/api/v1/reports/overview?months=6')->assertOk()
            ->assertJsonPath('data.kpis.newPolicies', 1)->assertJsonPath('data.kpis.apeIssuedCents', 2400000)
            ->assertJsonCount(6, 'data.salesByMonth')->assertJsonPath('data.topProducts.0.name', 'PRULife');

        $this->getJson('/api/v1/settings')->assertOk()->assertJsonPath('data.profile.name', 'Danina Roselle Matulac')
            ->assertJsonPath('data.automation.lapseThresholdDays', 5)->assertJsonPath('data.automation.requireApproval', true)
            ->assertJsonPath('data.automation.birthdays.days', [7, 3, 0]);
        $this->putJson('/api/v1/settings/target', ['monthlyApeCents' => 100])->assertStatus(422)->assertJsonValidationErrors(['monthlyApeCents']);
        $this->putJson('/api/v1/settings/target', ['monthlyApeCents' => 150000000])->assertNoContent();
        $rules = ['enabled' => true, 'days' => [0, 7]];
        $this->putJson('/api/v1/settings/automation', ['birthdays' => ['enabled' => true, 'days' => [1, 1]], 'anniversaries' => $rules, 'premiumReminders' => $rules, 'policyReviews' => $rules, 'lapseThresholdDays' => 99])
            ->assertStatus(422)->assertJsonValidationErrors(['birthdays', 'lapseThresholdDays']);
        $this->putJson('/api/v1/settings/automation', ['birthdays' => $rules, 'anniversaries' => $rules, 'premiumReminders' => $rules, 'policyReviews' => $rules, 'lapseThresholdDays' => 7])->assertNoContent();
        $this->getJson('/api/v1/settings')->assertJsonPath('data.automation.birthdays.days', [7, 0])->assertJsonPath('data.targets.monthlyApeCents', 150000000)->assertJsonPath('data.automation.lapseThresholdDays', 7);
        $this->putJson('/api/v1/settings/profile', ['name' => 'Danina Roselle Matulac', 'email' => 'danina@example.com', 'phone' => '0917 000 1111', 'agency' => 'Agency'])->assertNoContent();

        $rows = [
            ['firstName' => 'Ana', 'lastName' => 'Cruz', 'phone' => '09170001234', 'email' => '', 'birthDate' => '1990-01-01', 'status' => 'active'],
            ['firstName' => 'Rosa', 'lastName' => 'Lim', 'phone' => '', 'email' => 'rosa@example.com', 'birthDate' => '1980-02-02', 'status' => 'active'],
            ['firstName' => '', 'lastName' => 'X', 'phone' => '', 'email' => '', 'birthDate' => '', 'status' => 'nope'],
        ];
        $this->postJson('/api/v1/settings/imports/preview', ['rows' => $rows])->assertJsonPath('data.create', 1)->assertJsonPath('data.duplicate', 1)->assertJsonPath('data.error', 1);
        $this->postJson('/api/v1/settings/imports', ['fileName' => 'clients.csv', 'rows' => $rows])->assertCreated()->assertJsonPath('data.created', 1)->assertJsonPath('data.status', 'completed_with_errors');
        $this->getJson('/api/v1/settings/imports')->assertJsonCount(1, 'data');
        $this->getJson('/api/v1/clients?tag=Imported')->assertJsonPath('meta.total', 1);

        $backup = $this->postJson('/api/v1/settings/backups')->assertCreated()->json('data');
        $this->assertStringContainsString('Rosa', $backup['json']);
        $this->assertStringNotContainsString('password', $backup['json']);
        $this->getJson('/api/v1/settings/backups')->assertJsonCount(1, 'data');
        $actions = array_column($this->getJson('/api/v1/settings/audit')->json('data'), 'action');
        $this->assertContains('Imported clients', $actions);
        $this->assertContains('Updated monthly sales target', $actions);
    }

    public function test_workspace_records_are_isolated_per_advisor(): void
    {
        $this->seedAdvisor();
        $rv = $this->postJson('/api/v1/reviews', ['policyId' => $this->policyId, 'dueDate' => Manila::today()])->json('data.id');
        $nb = $this->postJson('/api/v1/new-business', ['clientId' => (string) $this->client->id, 'productName' => 'PRUHealth', 'productType' => 'health', 'apeCents' => 3000000])->json('data.id');
        $op = $this->postJson('/api/v1/pipeline', ['clientId' => (string) $this->client->id, 'title' => 'Education plan', 'expectedPremiumCents' => 5000000, 'stage' => 'lead'])->json('data.id');

        $this->actingAs(User::factory()->create());
        foreach (['/api/v1/reviews', '/api/v1/deliveries', '/api/v1/after-sales', '/api/v1/new-business', '/api/v1/pipeline', '/api/v1/settings/imports', '/api/v1/settings/backups', '/api/v1/settings/audit'] as $url) {
            $this->getJson($url)->assertOk()->assertJsonCount(0, 'data');
        }
        $this->postJson("/api/v1/reviews/{$rv}/reopen")->assertNotFound();
        $this->postJson("/api/v1/new-business/{$nb}/stage", ['stage' => 'declined'])->assertNotFound();
        $this->deleteJson("/api/v1/pipeline/{$op}")->assertNotFound();
        $this->postJson('/api/v1/reviews', ['policyId' => $this->policyId, 'dueDate' => Manila::today()])->assertStatus(422);
        $this->postJson('/api/v1/after-sales', ['clientId' => (string) $this->client->id, 'type' => 'check_in', 'dueDate' => Manila::today()])->assertStatus(422)->assertJsonValidationErrors(['clientId']);
        $this->getJson('/api/v1/reports/overview')->assertJsonPath('data.kpis.newPolicies', 0);
    }
}
