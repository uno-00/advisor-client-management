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

    public function test_after_sales_stages_and_policy_delivery(): void
    {
        $this->seedAdvisor();
        // a Policy Delivery follow-up is opened automatically for the in-force policy, at "Initial Email"
        $dl = $this->getJson('/api/v1/after-sales?stage=open')->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.type', 'policy_delivery')->assertJsonPath('data.0.stage', 'initial_email')->assertJsonPath('data.0.clientName', 'Rosa Lim')
            ->json('data.0.id');
        $this->postJson("/api/v1/after-sales/{$dl}/stage", ['stage' => 'nope'])->assertStatus(422)->assertJsonValidationErrors(['stage']);
        $this->postJson("/api/v1/after-sales/{$dl}/stage", ['stage' => 'outstanding_requirement', 'notes' => 'Waiting for the signed acknowledgement'])->assertNoContent();
        $this->getJson('/api/v1/after-sales?stage=outstanding_requirement')->assertJsonCount(1, 'data')->assertJsonPath('data.0.notes', 'Waiting for the signed acknowledgement');
        $this->postJson("/api/v1/after-sales/{$dl}/stage", ['stage' => 'completed'])->assertNoContent();
        $this->getJson('/api/v1/after-sales?stage=open')->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/after-sales?stage=completed')->assertJsonCount(1, 'data')->assertJsonPath('data.0.completedDate', Manila::today());
        $this->assertSame(Manila::today(), $this->client->fresh()->last_contacted_at?->toDateString());

        $this->postJson('/api/v1/after-sales', ['clientId' => (string) $this->client->id, 'type' => 'service_request', 'stage' => 'pending'])->assertStatus(422)->assertJsonValidationErrors(['type']);
        $this->postJson('/api/v1/after-sales', ['type' => 'check_in'])->assertStatus(422)->assertJsonValidationErrors(['clientId'])->assertJsonPath('errors.clientId.0', 'Choose the policy insured.');
        $as = $this->postJson('/api/v1/after-sales', ['clientId' => (string) $this->client->id, 'policyId' => $this->policyId, 'type' => 'customer_info_update', 'stage' => 'pending'])->assertCreated()->json('data.id');
        $this->getJson('/api/v1/after-sales?stage=pending')->assertJsonCount(1, 'data')->assertJsonPath('data.0.type', 'customer_info_update')->assertJsonPath('data.0.policyNumber', 'PL-500');
        $this->deleteJson("/api/v1/after-sales/{$as}")->assertNoContent();
        $this->getJson('/api/v1/after-sales')->assertJsonCount(1, 'data');
    }

    public function test_appointment_status_done_reschedule_cancelled_no_show(): void
    {
        $this->seedAdvisor();
        $this->postJson('/api/v1/appointments', ['type' => 'Lunch', 'clientName' => 'Rosa Lim', 'title' => 'Catch-up', 'date' => Manila::today()])->assertStatus(422)->assertJsonValidationErrors(['type']);
        $id = $this->postJson('/api/v1/appointments', ['type' => 'Consultation', 'clientName' => 'Rosa Lim', 'title' => 'Retirement consultation', 'date' => Manila::addDays(Manila::today(), 3), 'time' => '14:30'])
            ->assertCreated()->assertJsonPath('data.status', 'scheduled')->assertJsonPath('data.time', '14:30')->assertJsonPath('data.clientId', (string) $this->client->id)->json('data.id');

        $this->postJson("/api/v1/appointments/{$id}/status", ['status' => 'maybe'])->assertStatus(422)->assertJsonValidationErrors(['status']);
        $this->postJson("/api/v1/appointments/{$id}/status", ['status' => 'rescheduled'])->assertStatus(422)->assertJsonValidationErrors(['date']);
        $this->postJson("/api/v1/appointments/{$id}/status", ['status' => 'rescheduled', 'date' => Manila::addDays(Manila::today(), -1)])->assertStatus(422)->assertJsonValidationErrors(['date']);
        $this->postJson("/api/v1/appointments/{$id}/status", ['status' => 'rescheduled', 'date' => Manila::addDays(Manila::today(), 7), 'time' => '25:00'])->assertStatus(422)->assertJsonValidationErrors(['time']);
        $this->postJson("/api/v1/appointments/{$id}/status", ['status' => 'rescheduled', 'date' => Manila::addDays(Manila::today(), 7), 'time' => '09:00'])
            ->assertOk()->assertJsonPath('data.status', 'rescheduled')->assertJsonPath('data.date', Manila::addDays(Manila::today(), 7))->assertJsonPath('data.time', '09:00')->assertJsonPath('data.completed', false);

        foreach (['cancelled', 'no_show', 'done'] as $s) {
            $this->postJson("/api/v1/appointments/{$id}/status", ['status' => $s])->assertOk()->assertJsonPath('data.status', $s)->assertJsonPath('data.completed', true);
        }
        $this->assertSame(Manila::today(), $this->client->fresh()->last_contacted_at?->toDateString());
        $this->postJson("/api/v1/appointments/{$id}/reopen")->assertOk()->assertJsonPath('data.status', 'scheduled')->assertJsonPath('data.completed', false);
        $this->getJson('/api/v1/appointments')->assertJsonCount(1, 'data')->assertJsonPath('data.0.type', 'Consultation');

        $this->actingAs(User::factory()->create());
        $this->postJson("/api/v1/appointments/{$id}/status", ['status' => 'done'])->assertNotFound();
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
        $ap = $this->postJson('/api/v1/appointments', ['type' => 'Policy Review', 'clientName' => 'Rosa Lim', 'title' => 'Policy review', 'date' => Manila::today()])->json('data.id');
        $as = $this->getJson('/api/v1/after-sales')->json('data.0.id');
        $nb = $this->postJson('/api/v1/new-business', ['clientId' => (string) $this->client->id, 'productName' => 'PRUHealth', 'productType' => 'health', 'apeCents' => 3000000])->json('data.id');
        $op = $this->postJson('/api/v1/pipeline', ['clientId' => (string) $this->client->id, 'title' => 'Education plan', 'expectedPremiumCents' => 5000000, 'stage' => 'lead'])->json('data.id');

        $this->actingAs(User::factory()->create());
        foreach (['/api/v1/appointments', '/api/v1/after-sales', '/api/v1/new-business', '/api/v1/pipeline', '/api/v1/settings/imports', '/api/v1/settings/backups', '/api/v1/settings/audit'] as $url) {
            $this->getJson($url)->assertOk()->assertJsonCount(0, 'data');
        }
        $this->postJson("/api/v1/appointments/{$ap}/status", ['status' => 'no_show'])->assertNotFound();
        $this->postJson("/api/v1/after-sales/{$as}/stage", ['stage' => 'completed'])->assertNotFound();
        $this->postJson("/api/v1/new-business/{$nb}/stage", ['stage' => 'declined'])->assertNotFound();
        $this->deleteJson("/api/v1/pipeline/{$op}")->assertNotFound();
        $this->postJson('/api/v1/after-sales', ['clientId' => (string) $this->client->id, 'type' => 'check_in', 'stage' => 'pending'])->assertStatus(422)->assertJsonValidationErrors(['clientId']);
        $this->getJson('/api/v1/reports/overview')->assertJsonPath('data.kpis.newPolicies', 0);
    }
}
