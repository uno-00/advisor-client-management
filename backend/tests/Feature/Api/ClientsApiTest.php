<?php

namespace Tests\Feature\Api;

use App\Models\Client;
use App\Models\Task;
use App\Models\User;
use App\Services\AdvisorData;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ClientsApiTest extends TestCase
{
    use RefreshDatabase;

    private function payload(array $over = []): array
    {
        return array_merge([
            'firstName' => 'Maria', 'lastName' => 'Santos', 'phone' => '0917 123 4567', 'email' => 'maria@example.com',
            'birthDate' => '1990-05-14', 'status' => 'active', 'tags' => ['VIP'], 'address' => ['city' => 'Pasig', 'zip' => '1600'],
            'clientSince' => '2019-03-01', 'incomeBand' => '50k_100k',
        ], $over);
    }

    public function test_requires_sign_in(): void
    {
        $this->getJson('/api/v1/clients')->assertStatus(401);
        $this->getJson('/api/v1/tasks')->assertStatus(401);
    }

    /** Regression: a client's profile with tasks linked to them (e.g. made by the automation) must open. */
    public function test_client_profile_opens_with_linked_tasks(): void
    {
        $this->actingAs($u = User::factory()->create());
        $c = $u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => 'active', 'birth_date' => '1980-01-01']);
        $t = $c->hasMany(Task::class)->make(['title' => 'Follow up overdue premium', 'due_date' => '2026-12-01', 'priority' => 'High', 'status' => 'Pending', 'category' => 'Follow-up']);
        $t->user_id = $u->id;
        $t->save();

        $this->getJson("/api/v1/clients/{$c->id}")->assertOk()
            ->assertJsonPath('data.tasks.0.title', 'Follow up overdue premium')
            ->assertJsonPath('data.tasks.0.clientName', 'Rosa Lim');
    }

    public function test_create_list_show_update_and_filters(): void
    {
        $this->actingAs($u = User::factory()->create());

        $id = $this->postJson('/api/v1/clients', $this->payload())->assertCreated()->json('data.id');
        $this->assertIsString($id);

        $list = $this->getJson('/api/v1/clients?q=maria&perPage=10')->assertOk();
        $list->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.fullName', 'Maria Santos')
            ->assertJsonPath('data.0.phone', '09171234567')->assertJsonPath('data.0.tags', ['VIP'])
            ->assertJsonPath('data.0.clientSince', '2019-03-01');
        $this->getJson('/api/v1/clients?sinceYear=2019')->assertJsonPath('meta.total', 1);
        $this->getJson('/api/v1/clients?sinceYear=2020')->assertJsonPath('meta.total', 0);
        $this->getJson('/api/v1/clients?tag=VIP')->assertJsonPath('meta.total', 1);
        $this->getJson('/api/v1/clients?birthMonth=5')->assertJsonPath('meta.total', 1);
        $this->getJson('/api/v1/clients/tags')->assertJsonPath('data', ['VIP']);

        $this->getJson("/api/v1/clients/{$id}")->assertOk()
            ->assertJsonPath('data.firstName', 'Maria')->assertJsonPath('data.incomeBand', '50k_100k')
            ->assertJsonPath('data.address.city', 'Pasig')->assertJsonPath('data.timeline.0.type', 'client');

        $this->putJson("/api/v1/clients/{$id}", $this->payload(['lastName' => 'Reyes', 'tags' => ['Family']]))->assertOk();
        $this->assertSame('Reyes', Client::find($id)->last_name);
        $this->getJson('/api/v1/clients/tags')->assertJsonPath('data', ['Family']);
        // income band is stored encrypted
        $this->assertNotSame('50k_100k', \DB::table('clients')->where('id', $id)->value('income_band'));
    }

    /**
     * Regression: registering a policy issued before 2015 sets the client's issue date to it, and then every edit was
     * refused (the issue year had to be 2015 or later), so sex, civil status and occupation could not be changed.
     */
    public function test_a_client_with_an_old_policy_can_still_be_edited(): void
    {
        $this->actingAs(User::factory()->create());
        $id = $this->postJson('/api/v1/clients', $this->payload())->assertCreated()->json('data.id');
        $this->postJson('/api/v1/policies', [
            'ownerId' => $id, 'policyNumber' => 'PL-2009', 'productName' => 'Sample Plan', 'productType' => 'life', 'status' => 'in_force',
            'issueDate' => '2009-06-15', 'premiumCents' => 200000, 'mode' => 'annual', 'paymentMethod' => 'gcash',
            'insured' => ['name' => 'Maria Santos', 'relationship' => 'self'], 'beneficiaries' => [],
        ])->assertCreated();
        $since = $this->getJson("/api/v1/clients/{$id}")->assertJsonPath('data.clientSince', '2009-06-15')->json('data.clientSince');

        $this->putJson("/api/v1/clients/{$id}", $this->payload(['clientSince' => $since, 'sex' => 'female', 'civilStatus' => 'widowed', 'occupation' => 'Pharmacist', 'employer' => 'City Hospital']))->assertOk();
        $this->getJson("/api/v1/clients/{$id}")->assertJsonPath('data.sex', 'female')->assertJsonPath('data.civilStatus', 'widowed')
            ->assertJsonPath('data.occupation', 'Pharmacist')->assertJsonPath('data.employer', 'City Hospital')->assertJsonPath('data.clientSince', '2009-06-15');
        // Still no earlier than what was saved for this client.
        $this->putJson("/api/v1/clients/{$id}", $this->payload(['clientSince' => '2005-01-01']))->assertStatus(422)->assertJsonPath('errors.clientSince.0', 'The issue year can go back to 2009 at the earliest.');
    }

    /** Orphaned Client: inherited from an advisor who left; a client like any other, with issue years back to 1980. */
    public function test_orphaned_client_status(): void
    {
        $this->actingAs(User::factory()->create());
        $this->postJson('/api/v1/clients', $this->payload(['clientSince' => '2010-01-01']))->assertStatus(422)->assertJsonPath('errors.clientSince.0', 'The issue year can go back to 2015 at the earliest.');
        $id = $this->postJson('/api/v1/clients', $this->payload(['status' => 'orphaned', 'clientSince' => '1998-01-01']))->assertCreated()->json('data.id');
        $this->getJson("/api/v1/clients/{$id}")->assertJsonPath('data.status', 'orphaned')->assertJsonPath('data.clientSince', '1998-01-01');
        $this->getJson('/api/v1/clients?status=orphaned')->assertJsonPath('meta.total', 1);
        $this->postJson('/api/v1/clients', $this->payload(['firstName' => 'Ana', 'phone' => '0918 000 0000', 'email' => 'ana@example.com', 'status' => 'orphaned', 'clientSince' => '1975-01-01']))
            ->assertStatus(422)->assertJsonPath('errors.clientSince.0', 'The issue year can go back to 1980 at the earliest.');
        $this->postJson('/api/v1/clients', $this->payload(['status' => 'former']))->assertStatus(422)->assertJsonValidationErrors(['status']);
        // Counted as a client (reports), not a prospect.
        $this->getJson('/api/v1/reports/overview?months=12')->assertOk();
        $this->assertTrue(AdvisorData::isClientRecord(Client::find($id)));
    }

    public function test_validation_uses_frontend_field_names(): void
    {
        $this->actingAs(User::factory()->create());
        $this->postJson('/api/v1/clients', ['status' => 'active', 'address' => ['zip' => '12']])
            ->assertStatus(422)->assertJsonPath('code', 'validation_failed')
            ->assertJsonValidationErrors(['firstName', 'lastName', 'phone', 'birthDate', 'address.zip']);
        $this->postJson('/api/v1/clients', $this->payload(['clientSince' => '2010-01-01']))->assertStatus(422)->assertJsonValidationErrors(['clientSince']);
    }

    public function test_duplicates_are_blocked_unless_allowed(): void
    {
        $this->actingAs(User::factory()->create());
        $this->postJson('/api/v1/clients', $this->payload())->assertCreated();
        $this->postJson('/api/v1/clients', $this->payload(['email' => 'other@example.com']))
            ->assertStatus(409)->assertJsonPath('code', 'duplicate')->assertJsonPath('rule', 'BR-CLI-03')
            ->assertJsonPath('data.0.fullName', 'Maria Santos');
        $this->postJson('/api/v1/clients', $this->payload(['allowDuplicate' => true]))->assertCreated();
        $this->postJson('/api/v1/clients/quick', ['fullName' => 'Maria Santos', 'email' => 'maria@example.com', 'phone' => '', 'birthDate' => '', 'status' => 'prospect'])
            ->assertStatus(409)->assertJsonPath('code', 'duplicate');
    }

    public function test_quick_add_convert_archive_restore_notes_dependents_documents_and_bulk_tag(): void
    {
        $this->actingAs(User::factory()->create());
        $id = $this->postJson('/api/v1/clients/quick', ['fullName' => 'Juan Dela Cruz', 'email' => 'juan@example.com', 'phone' => '', 'birthDate' => '', 'status' => 'prospect'])
            ->assertCreated()->json('data.id');
        $this->assertSame('Juan Dela', Client::find($id)->first_name);

        $this->postJson("/api/v1/clients/{$id}/convert")->assertStatus(422)->assertJsonValidationErrors(['birthDate']);
        Client::whereKey($id)->update(['birth_date' => '1985-01-02']);
        $this->postJson("/api/v1/clients/{$id}/convert")->assertNoContent();
        $this->postJson("/api/v1/clients/{$id}/convert")->assertStatus(409)->assertJsonPath('rule', 'BR-CLI-02');

        $note = $this->postJson("/api/v1/clients/{$id}/notes", ['body' => 'Prefers calls after 6pm'])->assertCreated()->json('data.id');
        $this->postJson("/api/v1/clients/{$id}/notes", ['body' => str_repeat('a', 2001)])->assertStatus(422);
        $this->deleteJson("/api/v1/clients/{$id}/notes/{$note}")->assertNoContent();

        $this->postJson("/api/v1/clients/{$id}/dependents", ['name' => 'Ana Cruz', 'relationship' => 'child', 'isBeneficiary' => true, 'percent' => 70])->assertCreated();
        $this->postJson("/api/v1/clients/{$id}/dependents", ['name' => 'Ben Cruz', 'relationship' => 'child', 'isBeneficiary' => true, 'percent' => 40])
            ->assertStatus(422)->assertJsonValidationErrors(['percent']);

        $this->postJson("/api/v1/clients/{$id}/documents", ['name' => 'id.pdf.exe', 'sizeBytes' => 100, 'mimeType' => 'application/pdf', 'category' => 'id'])->assertStatus(422);
        $doc = $this->postJson("/api/v1/clients/{$id}/documents", ['name' => 'id.pdf', 'sizeBytes' => 1200, 'mimeType' => 'application/pdf', 'category' => 'id'])->assertCreated()->json('data.id');
        $this->getJson("/api/v1/clients/{$id}")->assertJsonCount(1, 'data.documents')->assertJsonCount(1, 'data.dependents');
        $this->deleteJson("/api/v1/clients/{$id}/documents/{$doc}")->assertNoContent();

        $this->postJson('/api/v1/clients/bulk-tag', ['ids' => [$id], 'tag' => 'Referral'])->assertJsonPath('data.updated', 1);

        $this->postJson("/api/v1/clients/{$id}/archive")->assertNoContent();
        $this->getJson('/api/v1/clients')->assertJsonPath('meta.total', 0);
        $this->getJson('/api/v1/clients?showArchived=true')->assertJsonPath('meta.total', 1);
        $this->postJson("/api/v1/clients/{$id}/restore")->assertNoContent();
        $this->getJson('/api/v1/clients')->assertJsonPath('meta.total', 1);
    }

    public function test_archiving_a_client_with_active_policies_needs_force(): void
    {
        $this->actingAs($u = User::factory()->create());
        $c = $u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => 'active', 'birth_date' => '1980-01-01']);
        $p = $c->policies()->make(['policy_number' => 'PL-0001', 'product_name' => 'PRULink', 'product_type' => 'vul', 'status' => 'in_force', 'mode' => 'annual', 'payment_method' => 'bank_transfer', 'insured_name' => 'Rosa Lim', 'premium_cents' => 3600000, 'issue_date' => '2020-01-15', 'sum_assured_cents' => 100000000]);
        $p->user_id = $u->id;
        $p->save();

        $this->postJson("/api/v1/clients/{$c->id}/archive")->assertStatus(409)->assertJsonPath('rule', 'BR-POL-05');
        $this->postJson("/api/v1/clients/{$c->id}/archive", ['force' => true])->assertNoContent();
    }

    public function test_permanent_delete_only_for_archived_clients_without_policies(): void
    {
        $this->actingAs($u = User::factory()->create());
        $id = $this->postJson('/api/v1/clients', $this->payload())->assertCreated()->json('data.id');
        $this->postJson("/api/v1/clients/{$id}/notes", ['body' => 'Test note'])->assertSuccessful();

        // Not archived yet → refused.
        $this->deleteJson("/api/v1/clients/{$id}")->assertStatus(409)->assertJsonPath('rule', 'BR-CLI-05');
        $this->postJson("/api/v1/clients/{$id}/archive")->assertNoContent();
        $this->deleteJson("/api/v1/clients/{$id}")->assertNoContent();
        $this->assertDatabaseMissing('clients', ['id' => $id]);
        $this->assertDatabaseMissing('client_notes', ['client_id' => $id]);
        $this->getJson("/api/v1/clients/{$id}")->assertNotFound();

        // A client with a policy stays archived: their policy and premium history is never deleted.
        $c = $u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => 'active', 'birth_date' => '1980-01-01', 'archived_at' => now()]);
        $p = $c->policies()->make(['policy_number' => 'PL-0002', 'product_name' => 'PRULink', 'product_type' => 'vul', 'status' => 'lapsed', 'mode' => 'annual', 'payment_method' => 'bank_transfer', 'insured_name' => 'Rosa Lim', 'premium_cents' => 3600000, 'issue_date' => '2020-01-15']);
        $p->user_id = $u->id;
        $p->save();
        $this->deleteJson("/api/v1/clients/{$c->id}")->assertStatus(409)->assertJsonPath('rule', 'BR-CLI-05');
        $this->assertDatabaseHas('clients', ['id' => $c->id]);

        // Another advisor cannot delete it.
        $this->actingAs(User::factory()->create());
        $this->deleteJson("/api/v1/clients/{$c->id}")->assertNotFound();
    }

    public function test_advisors_cannot_see_or_change_each_others_clients_or_tasks(): void
    {
        $a = User::factory()->create();
        $b = User::factory()->create();
        $this->actingAs($a);
        $id = $this->postJson('/api/v1/clients', $this->payload())->json('data.id');
        $task = $this->postJson('/api/v1/tasks', ['title' => 'Call Maria', 'clientName' => 'Maria Santos', 'dueDate' => '2030-01-01', 'priority' => 'High', 'category' => 'Follow-up'])->json('data.id');

        $this->actingAs($b);
        $this->getJson('/api/v1/clients')->assertJsonPath('meta.total', 0);
        $this->getJson("/api/v1/clients/{$id}")->assertNotFound();
        $this->putJson("/api/v1/clients/{$id}", $this->payload())->assertNotFound();
        $this->postJson("/api/v1/clients/{$id}/archive")->assertNotFound();
        $this->postJson("/api/v1/clients/{$id}/notes", ['body' => 'x'])->assertNotFound();
        $this->postJson('/api/v1/clients/bulk-tag', ['ids' => [$id], 'tag' => 'Hack'])->assertJsonPath('data.updated', 0);
        $this->getJson('/api/v1/tasks')->assertJsonCount(0, 'data');
        $this->postJson("/api/v1/tasks/{$task}/complete")->assertNotFound();
        $this->deleteJson("/api/v1/tasks/{$task}")->assertNotFound();
        // B may create a client with the same details: duplicates are per advisor
        $this->postJson('/api/v1/clients', $this->payload())->assertCreated();
    }

    public function test_tasks_and_appointments(): void
    {
        $this->actingAs($u = User::factory()->create());
        $u->clients()->create(['first_name' => 'Maria', 'last_name' => 'Santos', 'status' => 'active']);

        $this->postJson('/api/v1/tasks', ['title' => '', 'dueDate' => 'x', 'priority' => 'Urgent', 'category' => 'Nope'])
            ->assertStatus(422)->assertJsonValidationErrors(['title', 'dueDate', 'priority', 'category']);
        $id = $this->postJson('/api/v1/tasks', ['title' => 'Call Maria', 'clientName' => 'maria santos', 'dueDate' => '2030-01-01', 'dueTime' => '09:30', 'priority' => 'High', 'category' => 'Follow-up'])
            ->assertCreated()->assertJsonPath('data.clientName', 'Maria Santos')->assertJsonPath('data.dueTime', '09:30')->json('data.id');
        $this->postJson('/api/v1/tasks', ['title' => 'Admin', 'clientName' => 'Walk-in', 'dueDate' => '2029-01-01', 'priority' => 'Low', 'category' => 'Admin'])->assertCreated()->assertJsonPath('data.clientName', 'Walk-in');

        $this->getJson('/api/v1/tasks?status=pending')->assertJsonCount(2, 'data')->assertJsonPath('data.0.title', 'Admin');
        $this->getJson('/api/v1/tasks?q=maria')->assertJsonCount(1, 'data');
        $this->postJson("/api/v1/tasks/{$id}/complete")->assertJsonPath('data.status', 'Completed');
        $this->getJson('/api/v1/tasks?status=completed')->assertJsonCount(1, 'data');
        $this->postJson("/api/v1/tasks/{$id}/reopen")->assertJsonPath('data.status', 'Pending');
        $this->postJson("/api/v1/tasks/{$id}/reschedule", ['dueDate' => '2000-01-01'])->assertStatus(422)->assertJsonValidationErrors(['dueDate']);
        $this->postJson("/api/v1/tasks/{$id}/reschedule", ['dueDate' => '2031-02-03'])->assertJsonPath('data.dueDate', '2031-02-03');
        $this->deleteJson("/api/v1/tasks/{$id}")->assertNoContent();

        $this->postJson('/api/v1/appointments', ['type' => 'Meeting', 'clientName' => 'Maria Santos', 'title' => 'Coffee', 'date' => '2030-01-05'])
            ->assertCreated()->assertJsonPath('data.clientName', 'Maria Santos')->assertJsonPath('data.type', 'Meeting');
    }
}
