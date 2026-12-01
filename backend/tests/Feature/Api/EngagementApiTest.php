<?php

namespace Tests\Feature\Api;

use App\Mail\AdvisorEmail;
use App\Models\Client;
use App\Models\Installment;
use App\Models\User;
use App\Support\Manila;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class EngagementApiTest extends TestCase
{
    use RefreshDatabase;

    private Client $client;

    private Installment $overdue;

    private function seedAdvisor(): User
    {
        $u = User::factory()->create(['name' => 'Danina Roselle Matulac']);
        $today = Manila::today();
        $this->client = $u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => 'active', 'birth_date' => Manila::addDays($today, 4 - 365 * 30), 'email' => 'rosa@example.com']);
        $p = $this->client->policies()->make(['policy_number' => 'PL-77', 'product_name' => 'PRULife', 'product_type' => 'life', 'status' => 'in_force', 'mode' => 'monthly', 'payment_method' => 'auto_debit', 'premium_cents' => 150000, 'issue_date' => Manila::addDays($today, 10 - 365 * 3), 'insured_name' => 'Rosa Lim']);
        $p->user_id = $u->id;
        $p->save();
        $this->overdue = $p->installments()->create(['installment_no' => 1, 'due_date' => Manila::addDays($today, -26), 'amount_cents' => 150000]);
        $p->installments()->create(['installment_no' => 2, 'due_date' => Manila::addDays($today, -3), 'amount_cents' => 150000]);

        return $u;
    }

    public function test_lapses_are_flag_only_with_follow_ups(): void
    {
        $this->actingAs($this->seedAdvisor());
        $this->getJson('/api/v1/lapses')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.risk', 'critical')->assertJsonPath('data.0.daysOverdue', 26)
            ->assertJsonPath('data.0.balanceCents', 150000)->assertJsonPath('data.0.overdueCount', 1);
        $this->getJson('/api/v1/lapses?risk=anticipated')->assertJsonCount(0, 'data');

        $id = $this->overdue->id;
        $this->postJson("/api/v1/lapses/{$id}/follow-ups", ['channel' => 'call', 'note' => 'x'])->assertStatus(422)->assertJsonValidationErrors(['note']);
        $this->postJson("/api/v1/lapses/{$id}/follow-ups", ['channel' => 'call', 'note' => 'Will pay Friday', 'promisedDate' => Manila::addDays(Manila::today(), 3)])
            ->assertCreated()->assertJsonPath('data.channel', 'call');
        $this->getJson("/api/v1/lapses/{$id}/follow-ups")->assertJsonCount(1, 'data');
        $this->getJson('/api/v1/lapses')->assertJsonPath('data.0.lastFollowUp.note', 'Will pay Friday')->assertJsonPath('data.0.promisedDate', Manila::addDays(Manila::today(), 3));
        // the policy is never changed by the lapse module
        $this->assertSame('in_force', $this->client->policies()->first()->status);
        $this->assertSame(Manila::today(), $this->client->fresh()->last_contacted_at->toDateString());
    }

    public function test_greetings_are_drafted_once_and_never_sent_without_approval(): void
    {
        Mail::fake();
        $this->actingAs($this->seedAdvisor());
        $rows = $this->getJson('/api/v1/celebrations?withinDays=30')->assertOk()->json('data');
        $this->assertSame(['birthday', 'anniversary'], array_column($rows, 'kind'));

        $draft = $this->postJson('/api/v1/celebrations/greeting', ['key' => $rows[0]['key']])->assertOk()
            ->assertJsonPath('data.status', 'pending_approval')->assertJsonPath('data.subject', 'Happy birthday, Rosa!')->json('data');
        $this->assertStringContainsString('Danina Roselle Matulac', $draft['body']);
        $this->postJson('/api/v1/celebrations/greeting', ['key' => $rows[0]['key']])->assertJsonPath('data.id', $draft['id']);
        $this->getJson('/api/v1/celebrations')->assertJsonPath('data.0.draftId', $draft['id']);
        $anniv = $this->postJson('/api/v1/celebrations/greeting', ['key' => $rows[1]['key']])->json('data');
        $this->assertStringContainsString('PL-77', $anniv['body']);

        $this->postJson("/api/v1/email/drafts/{$draft['id']}/send")->assertStatus(409)->assertJsonPath('rule', 'BR-SAFE-02');
        Mail::assertNothingSent(); // nothing leaves before approval
        $this->postJson("/api/v1/email/drafts/{$draft['id']}/approve")->assertNoContent();
        Mail::assertNothingSent(); // approving does not send either
        $this->putJson("/api/v1/email/drafts/{$draft['id']}", ['subject' => 'x', 'body' => 'y'])->assertStatus(409)->assertJsonPath('rule', 'BR-EML-01');
        $this->postJson("/api/v1/email/drafts/{$draft['id']}/send")->assertNoContent();
        $this->getJson('/api/v1/email/drafts?status=sent')->assertJsonCount(1, 'data')->assertJsonPath('data.0.clientName', 'Rosa Lim');
        $this->postJson("/api/v1/email/drafts/{$draft['id']}/cancel")->assertStatus(409);
        // Exactly the approved email went out, as written, with replies going to the advisor.
        Mail::assertSentCount(1);
        Mail::assertSent(AdvisorEmail::class, fn (AdvisorEmail $m) => $m->subjectLine === 'Happy birthday, Rosa!' && str_contains($m->bodyText, 'Danina Roselle Matulac') && $m->hasTo($draft['to']));
    }

    public function test_compose_templates_reject_and_reminder_drafts(): void
    {
        $this->actingAs($this->seedAdvisor());
        $tpls = $this->getJson('/api/v1/email/templates')->assertOk()->json('data');
        $this->assertCount(8, $tpls);
        $this->postJson('/api/v1/email/templates', ['name' => 'Birthday greeting', 'category' => 'birthday', 'subject' => 'Hi', 'body' => 'Hello'])->assertStatus(422)->assertJsonValidationErrors(['name']);
        $new = $this->postJson('/api/v1/email/templates', ['name' => 'Fund update', 'category' => 'general', 'subject' => 'Update', 'body' => 'Hi {{first_name}}'])->assertOk()->json('data.id');
        $this->deleteJson("/api/v1/email/templates/{$new}")->assertNoContent();

        $this->postJson('/api/v1/email/drafts', ['clientIds' => [], 'subject' => '', 'body' => 'Hi {{firstname}}'])->assertStatus(422)->assertJsonValidationErrors(['clientIds', 'subject', 'body']);
        $made = $this->postJson('/api/v1/email/drafts', ['clientIds' => [(string) $this->client->id], 'subject' => 'Premium {{policy_number}}', 'body' => 'Hi {{first_name}}, {{amount}} due {{due_date}}'])
            ->assertCreated()->assertJsonPath('data.0.subject', 'Premium PL-77')->json('data.0');
        $this->assertStringContainsString('₱1,500.00', $made['body']);
        $this->postJson("/api/v1/email/drafts/{$made['id']}/reject", ['reason' => 'Wrong tone'])->assertNoContent();
        $this->getJson('/api/v1/email/drafts?status=rejected')->assertJsonPath('data.0.rejectedReason', 'Wrong tone');

        $r1 = $this->postJson("/api/v1/email/reminders/{$this->overdue->id}")->assertOk()->assertJsonPath('data.source', 'dashboard')->assertJsonPath('data.kind', 'premium_reminder')->json('data.id');
        $this->postJson("/api/v1/email/reminders/{$this->overdue->id}")->assertJsonPath('data.id', $r1);
        $this->getJson('/api/v1/system/status')->assertJsonPath('data.pendingApprovals', 1);
        $this->getJson('/api/v1/lapses')->assertJsonPath('data.0.pendingDraftId', $r1);
    }

    public function test_engagement_data_is_isolated_per_advisor(): void
    {
        $this->actingAs($this->seedAdvisor());
        $draft = $this->postJson("/api/v1/email/reminders/{$this->overdue->id}")->json('data.id');

        $this->actingAs(User::factory()->create());
        $this->getJson('/api/v1/lapses')->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/celebrations')->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/email/drafts')->assertJsonCount(0, 'data');
        $this->postJson("/api/v1/email/drafts/{$draft}/approve")->assertNotFound();
        $this->postJson("/api/v1/email/reminders/{$this->overdue->id}")->assertNotFound();
        $this->postJson("/api/v1/lapses/{$this->overdue->id}/follow-ups", ['channel' => 'call', 'note' => 'hello'])->assertNotFound();
        $this->postJson('/api/v1/email/drafts', ['clientIds' => [(string) $this->client->id], 'subject' => 'Hi', 'body' => 'Hello'])->assertStatus(422)->assertJsonValidationErrors(['clientIds']);
    }
}
