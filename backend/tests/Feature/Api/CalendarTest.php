<?php

namespace Tests\Feature\Api;

use App\Models\AfterSale;
use App\Models\Appointment;
use App\Models\Policy;
use App\Models\Task;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

/** GET /api/v1/calendar — everything with a date, for the Calendar page. */
class CalendarTest extends TestCase
{
    use RefreshDatabase;

    private function make(string $class, array $attrs)
    {
        $m = new $class;
        $m->forceFill($attrs)->save();

        return $m;
    }

    public function test_the_calendar_shows_every_dated_thing_in_the_range(): void
    {
        $this->travelTo(Carbon::parse('2026-06-15 10:00', 'Asia/Manila'));
        $this->actingAs($u = User::factory()->create());
        $rosa = $u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => 'active', 'birth_date' => '1990-06-20', 'client_since' => '2021-01-01']);
        $u->clients()->create(['first_name' => 'Old', 'last_name' => 'Client', 'status' => 'inactive', 'birth_date' => '1980-06-21']); // inactive: no greeting
        $policyId = $this->postJson('/api/v1/policies', [
            'ownerId' => (string) $rosa->id, 'policyNumber' => 'PL-7001', 'productName' => 'PRULife Plan', 'productType' => 'life',
            'status' => 'in_force', 'issueDate' => '2021-06-20', 'premiumCents' => 250000, 'mode' => 'monthly', 'paymentMethod' => 'auto_debit',
            'insured' => ['name' => 'Rosa Lim', 'relationship' => 'self'], 'beneficiaries' => [['name' => 'Ana Lim', 'relationship' => 'child', 'percent' => 100]],
        ])->assertCreated()->json('data.id');
        $policy = Policy::findOrFail($policyId);

        $this->make(Task::class, ['user_id' => $u->id, 'client_id' => $rosa->id, 'title' => 'Call about requirements', 'due_date' => '2026-06-16', 'due_time' => '09:30', 'priority' => 'High', 'status' => 'Pending', 'category' => 'Follow-up']);
        $this->make(Task::class, ['user_id' => $u->id, 'title' => 'File papers', 'contact_name' => 'Office', 'due_date' => '2026-06-12', 'priority' => 'Low', 'status' => 'Completed', 'category' => 'Admin']);
        $this->make(Task::class, ['user_id' => $u->id, 'title' => 'Late follow-up', 'due_date' => '2026-06-03', 'priority' => 'Medium', 'status' => 'Pending', 'category' => 'Follow-up']);
        $this->make(Task::class, ['user_id' => $u->id, 'title' => 'Next month', 'due_date' => '2026-07-02', 'priority' => 'Medium', 'status' => 'Pending', 'category' => 'Follow-up']);
        $this->make(Appointment::class, ['user_id' => $u->id, 'client_id' => $rosa->id, 'type' => 'Meeting', 'title' => 'Coffee and review', 'date' => '2026-06-18', 'time' => '14:00', 'detail' => 'SM Megamall']);
        $this->make(Appointment::class, ['user_id' => $u->id, 'client_id' => $rosa->id, 'type' => 'Policy Review', 'title' => 'Policy review · PL-7001', 'date' => '2026-06-25', 'status' => 'rescheduled']);
        $this->make(Appointment::class, ['user_id' => $u->id, 'client_id' => $rosa->id, 'type' => 'Consultation', 'title' => 'Called off', 'date' => '2026-06-09', 'status' => 'cancelled', 'completed_at' => '2026-06-09 10:00']);
        // After Sales follow-ups (Policy Delivery included) have a status stage, not a date: they are not on the calendar.
        $this->make(AfterSale::class, ['user_id' => $u->id, 'client_id' => $rosa->id, 'policy_id' => $policy->id, 'type' => 'check_in', 'stage' => 'pending', 'status' => 'open']);

        $events = collect($this->getJson('/api/v1/calendar?from=2026-06-01&to=2026-06-30')->assertOk()->json('data'));
        $by = fn (string $kind) => $events->where('kind', $kind)->values();

        $this->assertSame(['2026-06-16', '2026-06-12', '2026-06-03'], $by('task')->sortByDesc('date')->pluck('date')->values()->all());
        $this->assertTrue($by('task')->firstWhere('title', 'File papers')['done']);
        $this->assertTrue($by('task')->firstWhere('title', 'Late follow-up')['overdue']);
        $this->assertSame('09:30', $by('task')->firstWhere('title', 'Call about requirements')['time']);
        $this->assertFalse($events->contains('title', 'Next month'));

        $coffee = $by('appointment')->firstWhere('title', 'Coffee and review');
        $this->assertSame(['date' => '2026-06-18', 'time' => '14:00', 'clientName' => 'Rosa Lim', 'href' => "/clients/{$rosa->id}"], array_intersect_key($coffee, array_flip(['date', 'time', 'clientName', 'href'])));
        $this->assertSame('Meeting · SM Megamall', $coffee['detail']);

        $birthdays = $by('birthday');
        $this->assertCount(1, $birthdays); // the inactive client gets none
        $this->assertSame(['2026-06-20', 'Rosa Lim turns 36'], [$birthdays[0]['date'], $birthdays[0]['title']]);
        $this->assertSame(['2026-06-20', '5th policy anniversary'], [$by('anniversary')[0]['date'], $by('anniversary')[0]['title']]);

        $premium = $by('premium')->firstWhere('date', '2026-06-20');
        $this->assertSame(['Premium due · PL-7001', '/payments', 'Rosa Lim'], [$premium['title'], $premium['href'], $premium['clientName']]);
        $this->assertArrayNotHasKey('overdue', $premium); // not due yet

        $review = $by('appointment')->firstWhere('title', 'Policy review · PL-7001');
        $this->assertSame(['2026-06-25', 'rescheduled', false], [$review['date'], $review['appointmentStatus'], $review['done'] ?? false]);
        $off = $by('appointment')->firstWhere('title', 'Called off');
        $this->assertSame(['cancelled', true], [$off['appointmentStatus'], $off['done']]);
        $this->assertArrayNotHasKey('overdue', $off); // closed: never overdue
        $this->assertEmpty($events->whereNotIn('kind', ['appointment', 'birthday', 'anniversary', 'premium', 'task']));

        // Ordered by date, then time.
        $this->assertSame($events->pluck('date')->sort()->values()->all(), $events->pluck('date')->all());

        // After its due date an unpaid premium shows as overdue; once paid it leaves the calendar.
        $this->travelTo(Carbon::parse('2026-06-25 10:00', 'Asia/Manila'));
        $late = collect($this->getJson('/api/v1/calendar?from=2026-06-01&to=2026-06-30')->json('data'))->firstWhere('id', $premium['id']);
        $this->assertTrue($late['overdue']);
        $installment = $policy->installments()->whereDate('due_date', '2026-06-20')->firstOrFail();
        $this->postJson("/api/v1/payments/installments/{$installment->id}", ['amountCents' => 250000, 'date' => '2026-06-25', 'method' => 'gcash'])->assertCreated();
        $this->assertNull(collect($this->getJson('/api/v1/calendar?from=2026-06-01&to=2026-06-30')->json('data'))->firstWhere('id', "prem-{$installment->id}"));

        // Birthdays and anniversaries repeat every year (a range crossing the new year works).
        $dec = collect($this->getJson('/api/v1/calendar?from=2026-12-20&to=2027-01-31')->assertOk()->json('data'));
        $this->assertFalse($dec->contains('kind', 'birthday'));
        $this->getJson('/api/v1/calendar?from=2027-06-01&to=2027-06-30')->assertOk()->assertJsonFragment(['title' => 'Rosa Lim turns 37']);

        // Another advisor sees nothing of this.
        $this->actingAs(User::factory()->create());
        $this->getJson('/api/v1/calendar?from=2026-06-01&to=2026-06-30')->assertOk()->assertJsonCount(0, 'data');
    }

    /** Appointments open in the Calendar (details, delete); tasks link to the right Tasks tab, already searched. */
    public function test_appointments_can_be_deleted_and_tasks_link_to_their_tab(): void
    {
        $this->travelTo(Carbon::parse('2026-06-15 10:00', 'Asia/Manila'));
        $this->actingAs($u = User::factory()->create());
        $a = $this->postJson('/api/v1/appointments', ['type' => 'Meeting', 'clientName' => 'Gina Someone', 'title' => 'Fund value meeting', 'date' => '2026-06-16', 'detail' => 'Coffee shop'])->assertCreated()->json('data');
        $this->make(Task::class, ['user_id' => $u->id, 'title' => 'Late call', 'due_date' => '2026-06-10', 'priority' => 'High', 'status' => 'Pending', 'category' => 'Follow-up']);
        $this->make(Task::class, ['user_id' => $u->id, 'title' => 'Next week', 'due_date' => '2026-06-20', 'priority' => 'Low', 'status' => 'Pending', 'category' => 'Admin']);

        $events = collect($this->getJson('/api/v1/calendar?from=2026-06-01&to=2026-06-30')->json('data'));
        $appt = $events->firstWhere('kind', 'appointment');
        // Not one of the advisor's clients: no client link, the details open in the Calendar.
        $this->assertSame(['Gina Someone', 'Meeting', 'Coffee shop', '/calendar?day=2026-06-16'], [$appt['clientName'], $appt['appointmentType'], $appt['notes'], $appt['href']]);
        $this->assertArrayNotHasKey('clientId', $appt);
        $this->assertSame('/tasks?tab=overdue&q=Late+call', $events->firstWhere('title', 'Late call')['href']);
        $this->assertSame('/tasks?tab=upcoming&q=Next+week', $events->firstWhere('title', 'Next week')['href']);

        // Another advisor cannot delete it; the owner can.
        $this->actingAs(User::factory()->create());
        $this->deleteJson("/api/v1/appointments/{$appt['appointmentId']}")->assertNotFound();
        $this->actingAs($u);
        $this->deleteJson("/api/v1/appointments/{$appt['appointmentId']}")->assertNoContent();
        $this->assertFalse(collect($this->getJson('/api/v1/calendar?from=2026-06-01&to=2026-06-30')->json('data'))->contains('kind', 'appointment'));
        $this->deleteJson("/api/v1/appointments/{$appt['appointmentId']}")->assertNotFound();
        $this->assertNotNull($a['id']);
    }

    /** Appointments show in Tasks & Follow-ups and can be ticked off; the Calendar and the Dashboard follow. */
    public function test_appointments_are_listed_and_can_be_ticked_off(): void
    {
        $this->travelTo(Carbon::parse('2026-06-15 10:00', 'Asia/Manila'));
        $this->actingAs($u = User::factory()->create());
        $rosa = $u->clients()->create(['first_name' => 'Gina', 'last_name' => 'Matulac', 'status' => 'active', 'birth_date' => '1990-01-01']);
        $id = $this->postJson('/api/v1/appointments', ['type' => 'Meeting', 'clientName' => 'gina matulac', 'title' => 'Fund value meeting', 'date' => '2026-06-15', 'detail' => 'Coffee shop'])->assertCreated()->json('data.id');
        $this->postJson('/api/v1/appointments', ['type' => 'Delivery', 'clientName' => 'Someone Else', 'title' => 'Deliver contract', 'date' => '2026-06-18'])->assertCreated();
        $this->make(Appointment::class, ['user_id' => $u->id, 'type' => 'Meeting', 'title' => 'Missed meeting', 'date' => '2026-06-10', 'contact_name' => 'Old Contact']);

        $list = $this->getJson('/api/v1/appointments')->assertOk()->json('data');
        $this->assertSame(['Missed meeting', 'Fund value meeting', 'Deliver contract'], array_column($list, 'title'));
        $this->assertEquals(['clientId' => (string) $rosa->id, 'clientName' => 'Gina Matulac', 'completed' => false], array_intersect_key($list[1], array_flip(['clientId', 'clientName', 'completed']))); // matched by name, any case
        $this->assertCount(1, $this->getJson('/api/v1/appointments?q=coffee')->json('data'));

        $this->assertTrue(collect($this->getJson('/api/v1/calendar?from=2026-06-01&to=2026-06-30')->json('data'))->firstWhere('title', 'Missed meeting')['overdue']);
        $this->assertTrue(collect($this->getJson('/api/v1/dashboard/panels')->json('data.events'))->contains('title', 'Fund value meeting'));

        // Ticked off: done everywhere; not "upcoming" on the Dashboard anymore; can be reopened.
        $this->postJson("/api/v1/appointments/{$id}/complete")->assertOk()->assertJsonPath('data.completed', true);
        $event = collect($this->getJson('/api/v1/calendar?from=2026-06-01&to=2026-06-30')->json('data'))->firstWhere('title', 'Fund value meeting');
        $this->assertTrue($event['done']);
        $this->assertArrayNotHasKey('overdue', $event);
        $this->assertFalse(collect($this->getJson('/api/v1/dashboard/panels')->json('data.events'))->contains('title', 'Fund value meeting'));
        $this->postJson("/api/v1/appointments/{$id}/reopen")->assertOk()->assertJsonPath('data.completed', false);

        // Another advisor sees and changes none of it.
        $this->actingAs(User::factory()->create());
        $this->getJson('/api/v1/appointments')->assertOk()->assertJsonCount(0, 'data');
        $this->postJson("/api/v1/appointments/{$id}/complete")->assertNotFound();
    }

    public function test_the_range_is_checked(): void
    {
        $this->actingAs(User::factory()->create());
        $this->getJson('/api/v1/calendar?from=2026-06-30&to=2026-06-01')->assertUnprocessable();
        $this->getJson('/api/v1/calendar?from=2026-02-30&to=2026-03-01')->assertUnprocessable();
        $this->getJson('/api/v1/calendar?from=2026-01-01&to=2026-12-31')->assertUnprocessable()->assertJsonValidationErrors('to');
        $this->getJson('/api/v1/calendar?from=2026-06-01&to=2026-07-12')->assertOk(); // a 6-week month view
        $this->getJson('/api/v1/calendar')->assertUnprocessable();
    }
}
