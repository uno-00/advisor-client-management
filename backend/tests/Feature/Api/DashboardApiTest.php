<?php

namespace Tests\Feature\Api;

use App\Models\Task;
use App\Models\User;
use App\Support\Manila;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class DashboardApiTest extends TestCase
{
    use RefreshDatabase;

    /** One advisor with one client, one active policy (one overdue installment) and two tasks. */
    private function seedAdvisor(): User
    {
        $u = User::factory()->create();
        $today = Manila::today();
        $c = $u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => 'active', 'birth_date' => Manila::addDays($today, 3 - 365 * 30), 'email' => 'rosa@example.com', 'client_since' => '2022-01-01']);
        $p = $c->policies()->make(['policy_number' => 'PL-1', 'product_name' => 'PRULife', 'product_type' => 'life', 'status' => 'in_force', 'mode' => 'monthly', 'payment_method' => 'auto_debit', 'premium_cents' => 100000, 'issue_date' => $today, 'insured_name' => 'Rosa Lim']);
        $p->user_id = $u->id;
        $p->save();
        $p->installments()->create(['installment_no' => 1, 'due_date' => Manila::addDays($today, -8), 'amount_cents' => 100000]);
        $p->installments()->create(['installment_no' => 2, 'due_date' => $today, 'amount_cents' => 100000]);
        foreach ([['Call Rosa', $today], ['Old follow-up', Manila::addDays($today, -2)]] as [$title, $due]) {
            $t = new Task(['title' => $title, 'due_date' => $due, 'priority' => 'High', 'category' => 'Follow-up', 'client_id' => $c->id]);
            $t->user_id = $u->id;
            $t->save();
        }
        $u->settingsOrDefault()->update(['monthly_ape_target_cents' => 2400000]);

        return $u;
    }

    public function test_summary_panels_charts_status_and_search_use_real_data(): void
    {
        $this->actingAs($this->seedAdvisor());

        $this->getJson('/api/v1/dashboard/summary')->assertOk()
            ->assertJsonPath('data.totalClients.value', 1)
            ->assertJsonPath('data.activePolicies.value', 1)
            ->assertJsonPath('data.totalPremiums.annualCents', 1200000)
            ->assertJsonPath('data.overduePayments.count', 1)
            ->assertJsonPath('data.overduePayments.amountCents', 100000)
            ->assertJsonPath('data.pendingPayments.count', 1)
            ->assertJsonPath('data.upcomingBirthdays.count', 1)
            ->assertJsonPath('data.tasks.dueToday', 1)
            ->assertJsonPath('data.tasks.overdue', 1)
            ->assertJsonPath('data.sales.apeThisMonthCents', 1200000)
            ->assertJsonPath('data.sales.attainmentPct', 50);

        $this->getJson('/api/v1/dashboard/panels')->assertOk()
            ->assertJsonCount(1, 'data.tasksToday')->assertJsonPath('data.tasksToday.0.clientName', 'Rosa Lim')
            ->assertJsonCount(1, 'data.tasksOverdue')
            ->assertJsonCount(2, 'data.premiums')->assertJsonPath('data.premiums.0.status', 'overdue')
            ->assertJsonPath('data.events.0.type', 'Birthday')
            ->assertJsonCount(7, 'data.pipeline');

        $this->getJson('/api/v1/dashboard/charts')->assertOk()
            ->assertJsonCount(12, 'data.clientGrowth')->assertJsonCount(6, 'data.monthlySales')->assertJsonCount(4, 'data.taskCompletion')
            ->assertJsonPath('data.policyDistribution.0.type', 'life');

        $this->getJson('/api/v1/system/status')->assertJsonPath('data.anticipatedLapses', 1)->assertJsonPath('data.tasksDue', 2)->assertJsonPath('data.pendingApprovals', 0);
        $this->getJson('/api/v1/search?q=rosa')->assertJsonPath('data.0.group', 'Clients');
        $this->getJson('/api/v1/search?q=PL-1')->assertJsonPath('data.0.group', 'Policies');
    }

    public function test_notifications_can_be_read_and_dismissed(): void
    {
        $this->actingAs($this->seedAdvisor());
        $list = $this->getJson('/api/v1/notifications')->assertOk()->json('data');
        $this->assertSame(['lapse', 'birthday', 'task'], array_column($list, 'kind'));
        $this->assertFalse($list[0]['read']);

        $this->postJson("/api/v1/notifications/{$list[0]['id']}/read")->assertNoContent();
        $this->getJson('/api/v1/notifications')->assertJsonPath('data.0.read', true)->assertJsonPath('data.0.id', $list[0]['id']);
        $this->deleteJson("/api/v1/notifications/{$list[1]['id']}")->assertNoContent();
        $this->getJson('/api/v1/notifications')->assertJsonCount(2, 'data');
        $this->postJson('/api/v1/notifications/read-all')->assertNoContent();
        $this->assertSame([true, true], array_column($this->getJson('/api/v1/notifications')->json('data'), 'read'));
    }

    public function test_a_new_advisor_sees_an_empty_dashboard_not_someone_elses(): void
    {
        $this->seedAdvisor();
        $this->actingAs(User::factory()->create());
        $this->getJson('/api/v1/dashboard/summary')->assertJsonPath('data.totalClients.value', 0)->assertJsonPath('data.overduePayments.count', 0)->assertJsonPath('data.sales.targetCents', 0);
        $this->getJson('/api/v1/dashboard/panels')->assertJsonCount(0, 'data.premiums')->assertJsonCount(0, 'data.activities');
        $this->getJson('/api/v1/notifications')->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/search?q=rosa')->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/dashboard/summary')->assertOk();
    }

    public function test_dashboard_requires_sign_in(): void
    {
        foreach (['/api/v1/dashboard/summary', '/api/v1/dashboard/panels', '/api/v1/dashboard/charts', '/api/v1/system/status', '/api/v1/search?q=a', '/api/v1/notifications'] as $url) {
            $this->getJson($url)->assertStatus(401);
        }
    }
}
