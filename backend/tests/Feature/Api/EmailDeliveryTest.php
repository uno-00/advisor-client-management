<?php

namespace Tests\Feature\Api;

use App\Mail\AdvisorEmail;
use App\Models\Client;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** Approved emails and client updates are really delivered through the configured mail service. */
class EmailDeliveryTest extends TestCase
{
    use RefreshDatabase;

    private function advisor(): User
    {
        $u = User::factory()->create(['name' => 'Ana Reyes', 'email' => 'ana.advisor@example.com']);
        $this->actingAs($u);

        return $u;
    }

    private function client(User $u, string $first, ?string $email): Client
    {
        return $u->clients()->create(['first_name' => $first, 'last_name' => 'Cruz', 'status' => 'active', 'birth_date' => '1985-02-02', 'email' => $email]);
    }

    public function test_a_failed_send_keeps_the_email_approved_so_it_can_be_sent_again(): void
    {
        $u = $this->advisor();
        $c = $this->client($u, 'Rosa', 'rosa@example.com');
        $draft = $this->postJson('/api/v1/email/drafts', ['clientIds' => [(string) $c->id], 'subject' => 'Hello', 'body' => 'Hi {{first_name}}'])->assertCreated()->json('data.0');
        $this->postJson("/api/v1/email/drafts/{$draft['id']}/approve")->assertNoContent();

        Mail::shouldReceive('to')->once()->andThrow(new \RuntimeException('SMTP server unreachable'));
        $this->postJson("/api/v1/email/drafts/{$draft['id']}/send")->assertStatus(502)->assertJsonPath('code', 'email_failed');
        $this->getJson('/api/v1/email/drafts?status=approved')->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $draft['id']);
        $this->getJson('/api/v1/email/drafts?status=sent')->assertJsonCount(0, 'data');
    }

    public function test_approved_email_is_sent_from_the_advisor_with_replies_to_the_advisor(): void
    {
        Mail::fake();
        $u = $this->advisor();
        $c = $this->client($u, 'Rosa', 'rosa@example.com');
        $draft = $this->postJson('/api/v1/email/drafts', ['clientIds' => [(string) $c->id], 'subject' => 'Hello Rosa', 'body' => 'Hi {{first_name}}'])->json('data.0');
        $this->postJson("/api/v1/email/drafts/{$draft['id']}/approve")->assertNoContent();
        $this->postJson("/api/v1/email/drafts/{$draft['id']}/send")->assertNoContent();

        Mail::assertSent(AdvisorEmail::class, function (AdvisorEmail $m) {
            return $m->hasTo('rosa@example.com') && $m->hasReplyTo('ana.advisor@example.com') && $m->hasFrom(config('mail.from.address'), 'Ana Reyes')
                && $m->subjectLine === 'Hello Rosa' && $m->bodyText === 'Hi Rosa';
        });
    }

    public function test_client_update_goes_to_each_client_personalised_with_the_picture(): void
    {
        Storage::fake('local');
        Mail::fake();
        $u = $this->advisor();
        $rosa = $this->client($u, 'Rosa', 'rosa@example.com');
        $ben = $this->client($u, 'Ben', 'ben@example.com');
        $png = 'data:image/png;base64,'.base64_encode("\x89PNG\r\n\x1a\n".str_repeat("\0", 64));

        $upd = $this->postJson('/api/v1/client-updates', ['subject' => 'Fund update for {{first_name}}', 'body' => 'Hi {{first_name}}, your fund grew. — {{advisor_name}}', 'image' => ['name' => 'chart.png', 'sizeBytes' => 72, 'mimeType' => 'image/png', 'url' => $png], 'recipientIds' => [(string) $rosa->id, (string) $ben->id]])
            ->assertOk()->json('data');
        $this->postJson("/api/v1/client-updates/{$upd['id']}/send", ['confirmed' => true])->assertOk()->assertJsonPath('data.status', 'sent');

        Mail::assertSentCount(2);
        Mail::assertSent(AdvisorEmail::class, fn (AdvisorEmail $m) => $m->hasTo('rosa@example.com') && $m->subjectLine === 'Fund update for Rosa' && $m->bodyText === 'Hi Rosa, your fund grew. — Ana Reyes' && $m->image['name'] === 'chart.png');
        Mail::assertSent(AdvisorEmail::class, fn (AdvisorEmail $m) => $m->hasTo('ben@example.com') && $m->bodyText === 'Hi Ben, your fund grew. — Ana Reyes');
    }

    public function test_status_says_whether_an_email_service_is_set_up(): void
    {
        $this->advisor();
        config(['mail.default' => 'log']);
        $this->getJson('/api/v1/system/status')->assertJsonPath('data.emailDelivery', false);
        config(['mail.default' => 'smtp']);
        $this->getJson('/api/v1/system/status')->assertJsonPath('data.emailDelivery', true);
    }
}
