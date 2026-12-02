<?php

namespace Tests\Feature\Api;

use App\Models\AutomationLog;
use App\Models\Client;
use App\Models\EmailMessage;
use App\Models\Policy;
use App\Models\Task;
use App\Models\User;
use App\Services\AutomationService;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

/** The daily automation prepares drafts and tasks once, never sends without approval, never lapses a policy. */
class AutomationTest extends TestCase
{
    use RefreshDatabase;

    private User $u;

    private function at(string $date): void
    {
        $this->travelTo(Carbon::parse("{$date} 09:00", 'Asia/Manila'));
    }

    private function setUpAdvisor(): void
    {
        $this->at('2026-12-01');
        $this->u = User::factory()->create(['name' => 'Ana Reyes']);
        $this->actingAs($this->u);
    }

    private function client(string $first, ?string $email, string $birth = '1985-03-15'): Client
    {
        return $this->u->clients()->create(['first_name' => $first, 'last_name' => 'Cruz', 'status' => 'active', 'birth_date' => $birth, 'email' => $email, 'client_since' => '2024-01-01']);
    }

    /** A monthly policy issued on the 11th: its next premium is due 2026-12-11 (10 days after 2026-12-01). */
    private function policy(Client $c, string $method = 'gcash', string $number = 'PL-100'): Policy
    {
        $id = $this->postJson('/api/v1/policies', [
            'ownerId' => (string) $c->id, 'policyNumber' => $number, 'productName' => 'PRULife Plan', 'productType' => 'life',
            'status' => 'in_force', 'issueDate' => '2025-12-11', 'premiumCents' => 250000, 'mode' => 'monthly', 'paymentMethod' => $method,
            'insured' => ['name' => "{$c->first_name} Cruz", 'relationship' => 'self'], 'beneficiaries' => [['name' => 'Ben Cruz', 'relationship' => 'child', 'percent' => 100]],
        ])->assertCreated()->json('data.id');

        return Policy::findOrFail($id);
    }

    private function sweep(): array
    {
        return (new AutomationService(User::findOrFail($this->u->id)))->run();
    }

    private function reminders(Policy $p)
    {
        return EmailMessage::query()->whereIn('related_installment_id', $p->installments()->pluck('id'))->orderBy('id')->get();
    }

    public function test_birthday_greeting_draft_once_and_a_task_when_there_is_no_email(): void
    {
        $this->setUpAdvisor();
        $rosa = $this->client('Rosa', 'rosa@example.com', '1990-12-06'); // in 5 days (rule 7, 3, 0)
        $ben = $this->client('Ben', null, '1988-12-04');                  // in 3 days, no email
        $this->client('Later', 'later@example.com', '1990-12-20');         // in 19 days: not yet

        $s = $this->sweep();
        $this->assertSame(1, $s['drafts']);
        $d = EmailMessage::where('client_id', $rosa->id)->sole();
        $this->assertSame(['pending_approval', 'automation', 'birthday'], [$d->status, $d->source, $d->kind]);
        $this->assertSame(1, Task::where('client_id', $ben->id)->where('title', 'like', 'Greet Ben Cruz%')->count());

        // Running again (and on the next reminder days) creates nothing more.
        $this->sweep();
        $this->at('2026-12-03');
        $this->sweep();
        $this->assertSame(1, EmailMessage::where('kind', 'birthday')->count());
        $this->assertSame(1, Task::count());
    }

    public function test_premium_reminders_follow_the_reminder_days_and_never_stack(): void
    {
        $this->setUpAdvisor();
        $c = $this->client('Rosa', 'rosa@example.com');
        $p = $this->policy($c);

        $this->sweep(); // due in 10 days → the "15 days before" reminder
        $this->assertCount(1, $this->reminders($p));
        $first = $this->reminders($p)->first();
        $this->assertSame(['pending_approval', 'automation', 'premium_reminder'], [$first->status, $first->source, $first->kind]);

        // 7 days before: the first reminder still waits for approval → no second draft on top of it.
        $this->at('2026-12-04');
        $this->sweep();
        $this->assertCount(1, $this->reminders($p));

        // The advisor sends it; on the due day a new reminder is prepared.
        Mail::fake();
        $this->postJson("/api/v1/email/drafts/{$first->id}/approve")->assertNoContent();
        $this->postJson("/api/v1/email/drafts/{$first->id}/send")->assertNoContent();
        $this->at('2026-12-11');
        $this->sweep();
        $this->assertCount(2, $this->reminders($p));
        $this->assertSame('pending_approval', $this->reminders($p)->last()->status);
        Mail::assertSentCount(1); // only the one the advisor sent
    }

    public function test_paying_cancels_the_waiting_reminder(): void
    {
        $this->setUpAdvisor();
        $p = $this->policy($this->client('Rosa', 'rosa@example.com'));
        $this->sweep();
        $inst = $p->installments()->sole();
        $this->postJson("/api/v1/payments/installments/{$inst->id}", ['amountCents' => 250000, 'date' => '2026-12-01', 'method' => 'gcash'])->assertCreated();

        $s = $this->sweep();
        $this->assertSame(1, $s['cancelled']);
        $this->assertSame('cancelled', $this->reminders($p)->first()->status);
    }

    public function test_overdue_premium_gets_a_follow_up_task_and_past_due_draft_but_the_policy_never_lapses(): void
    {
        $this->setUpAdvisor();
        $c = $this->client('Rosa', 'rosa@example.com');
        $p = $this->policy($c);
        $this->at('2026-12-17'); // 6 days past the Dec 11 due date (lapse threshold 5)
        $this->sweep();

        $task = Task::where('priority', 'High')->sole();
        $this->assertStringContainsString('Follow up overdue premium', $task->title);
        $this->assertTrue($this->reminders($p)->contains(fn ($d) => $d->status === 'pending_approval'));
        $this->assertSame('in_force', $p->fresh()->status);

        $this->sweep();
        $this->assertSame(1, Task::where('priority', 'High')->count());
    }

    public function test_several_overdue_premiums_of_one_policy_make_one_follow_up_task(): void
    {
        $this->setUpAdvisor();
        $this->policy($this->client('Ben', null)); // no email
        $this->at('2027-01-17');                    // Dec 11 and Jan 11 both unpaid, 6+ days past due
        $this->sweep();

        $high = Task::where('priority', 'High')->get();
        $this->assertCount(1, $high);
        $this->assertStringContainsString('2 unpaid premiums (₱5,000.00), oldest due Dec 11, 2026 — no email: call or message', $high[0]->title);
        $this->assertSame(0, Task::where('title', 'like', 'Past-due reminder%')->count());
    }

    public function test_auto_debit_gets_no_client_reminder_only_a_check_task_after_the_due_date(): void
    {
        $this->setUpAdvisor();
        $p = $this->policy($this->client('Rosa', 'rosa@example.com'), 'auto_debit');
        $this->sweep();
        $this->assertCount(0, $this->reminders($p));
        $this->assertSame(0, Task::count());

        $this->at('2026-12-13');
        $this->sweep();
        $this->assertSame(1, Task::where('title', 'like', 'Check the auto-debit%')->count());
    }

    public function test_review_task_scheduled_emails_are_sent_and_pause_stops_everything(): void
    {
        $this->setUpAdvisor();
        Mail::fake();
        $c = $this->client('Rosa', 'rosa@example.com');
        $this->policy($c);
        // A Policy Review appointment gets a reminder task; a cancelled one does not.
        $this->postJson('/api/v1/appointments', ['type' => 'Policy Review', 'clientName' => 'Rosa '.$c->last_name, 'title' => 'Policy review', 'date' => '2026-12-02'])->assertCreated();
        $off = $this->postJson('/api/v1/appointments', ['type' => 'Policy Review', 'clientName' => 'Rosa '.$c->last_name, 'title' => 'Second review', 'date' => '2026-12-02'])->json('data.id');
        $this->postJson("/api/v1/appointments/{$off}/status", ['status' => 'cancelled'])->assertOk();

        // An email the advisor approved and scheduled for today is sent by the automation.
        $draft = $this->postJson('/api/v1/email/drafts', ['clientIds' => [(string) $c->id], 'subject' => 'Hello', 'body' => 'Hi {{first_name}}'])->json('data.0');
        $this->postJson("/api/v1/email/drafts/{$draft['id']}/approve", ['scheduledFor' => '2026-12-02'])->assertNoContent();

        // Paused: nothing at all.
        $this->postJson('/api/v1/settings/automation/pause', ['paused' => true])->assertNoContent();
        $this->getJson('/api/v1/system/status')->assertJsonPath('data.automationPaused', true);
        $this->at('2026-12-02');
        $s = $this->sweep();
        $this->assertTrue($s['paused']);
        $this->assertSame(0, Task::count() + AutomationLog::count());
        Mail::assertNothingSent();

        $this->postJson('/api/v1/settings/automation/pause', ['paused' => false])->assertNoContent();
        $this->postJson('/api/v1/settings/automation/run')->assertOk()->assertJsonPath('data.sent', 1);
        Mail::assertSentCount(1);
        $this->assertSame(1, Task::where('category', 'Policy Review')->count());
        $this->getJson('/api/v1/settings/automation/status')->assertJsonPath('data.paused', false)->assertJsonPath('data.lastRun.sent', 1);
    }

    public function test_approved_email_goes_out_at_the_chosen_date_and_time_once(): void
    {
        $this->setUpAdvisor();
        Mail::fake();
        $c = $this->client('Rosa', 'rosa@example.com');
        $draft = $this->postJson('/api/v1/email/drafts', ['clientIds' => [(string) $c->id], 'subject' => 'Hello', 'body' => 'Hi'])->json('data.0');

        // A moment that already passed is refused; a bad value too.
        $this->postJson("/api/v1/email/drafts/{$draft['id']}/approve", ['scheduledFor' => '2026-12-01T08:00'])->assertStatus(422)->assertJsonValidationErrors(['scheduledFor']);
        $this->postJson("/api/v1/email/drafts/{$draft['id']}/approve", ['scheduledFor' => '2026-12-05T25:00'])->assertStatus(422)->assertJsonValidationErrors(['scheduledFor']);

        $this->postJson("/api/v1/email/drafts/{$draft['id']}/approve", ['scheduledFor' => '2026-12-05T15:30'])->assertNoContent();
        $this->getJson('/api/v1/email/drafts?status=approved')->assertJsonPath('data.0.scheduledFor', '2026-12-05T15:30');

        $this->travelTo(Carbon::parse('2026-12-05 15:29', 'Asia/Manila'));
        $this->artisan('emails:send-scheduled')->assertSuccessful();
        Mail::assertNothingSent();

        $this->travelTo(Carbon::parse('2026-12-05 15:30', 'Asia/Manila'));
        $this->artisan('emails:send-scheduled')->assertSuccessful();
        $this->artisan('emails:send-scheduled')->assertSuccessful();
        $this->sweep(); // the hourly automation does not send it again either
        Mail::assertSentCount(1);
        $this->getJson('/api/v1/email/drafts?status=sent')->assertJsonCount(1, 'data');
    }

    public function test_disabled_rules_do_nothing(): void
    {
        $this->setUpAdvisor();
        $this->client('Rosa', 'rosa@example.com', '1990-12-06');
        $this->policy($this->client('Ben', 'ben@example.com'));
        $off = ['enabled' => false, 'days' => [7, 0]];
        $this->putJson('/api/v1/settings/automation', ['birthdays' => $off, 'anniversaries' => $off, 'premiumReminders' => $off, 'policyReviews' => $off, 'lapseThresholdDays' => 5])->assertNoContent();

        $s = $this->sweep();
        $this->assertSame(0, $s['drafts'] + $s['tasks']);
        $this->assertSame(0, EmailMessage::count());
    }
}
