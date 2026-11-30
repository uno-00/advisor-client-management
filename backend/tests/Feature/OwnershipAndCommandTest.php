<?php

namespace Tests\Feature;

use App\Models\Client;
use App\Models\User;
use Illuminate\Database\Eloquent\MassAssignmentException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class OwnershipAndCommandTest extends TestCase
{
    use RefreshDatabase;

    public function test_an_advisor_can_only_reach_their_own_records(): void
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();
        $client = $owner->clients()->create(['first_name' => 'Maria', 'last_name' => 'Santos']);

        $this->assertTrue(Gate::forUser($owner)->allows('view', $client));
        $this->assertTrue(Gate::forUser($owner)->allows('update', $client));
        $this->assertFalse(Gate::forUser($other)->allows('view', $client));
        $this->assertFalse(Gate::forUser($other)->allows('delete', $client));

        $this->assertSame([$client->id], Client::ownedBy($owner)->pluck('id')->all());
        $this->assertSame([], Client::ownedBy($other)->pluck('id')->all());
    }

    public function test_a_deactivated_advisor_loses_access_to_their_records(): void
    {
        $owner = User::factory()->create(['is_active' => false]);
        $client = $owner->clients()->create(['first_name' => 'Maria', 'last_name' => 'Santos']);

        $this->assertFalse(Gate::forUser($owner)->allows('view', $client));
    }

    public function test_user_id_cannot_be_mass_assigned(): void
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();

        $this->expectException(MassAssignmentException::class);
        $owner->clients()->create(['first_name' => 'Maria', 'last_name' => 'Santos', 'user_id' => $other->id]);
    }

    public function test_advisor_create_command_makes_an_account_with_a_hashed_password(): void
    {
        $this->artisan('advisor:create', ['--name' => 'Danina Roselle Matulac', '--email' => 'Danina@Example.test', '--agent-code' => 'AGT-7'])
            ->expectsQuestion('Password (at least 10 characters, letters and numbers)', 'CorrectHorse12')
            ->expectsQuestion('Repeat the password', 'CorrectHorse12')
            ->assertSuccessful();

        $user = User::where('email', 'danina@example.test')->firstOrFail();
        $this->assertSame('AGT-7', $user->agent_code);
        $this->assertTrue(Hash::check('CorrectHorse12', $user->password));
        $this->assertNotNull($user->settings);
    }

    public function test_advisor_create_rejects_weak_or_mismatched_passwords_and_duplicate_emails(): void
    {
        $this->artisan('advisor:create', ['--name' => 'A Person', '--email' => 'a@example.test'])
            ->expectsQuestion('Password (at least 10 characters, letters and numbers)', 'short')
            ->expectsQuestion('Repeat the password', 'short')
            ->assertFailed();

        $this->artisan('advisor:create', ['--name' => 'A Person', '--email' => 'a@example.test'])
            ->expectsQuestion('Password (at least 10 characters, letters and numbers)', 'CorrectHorse12')
            ->expectsQuestion('Repeat the password', 'CorrectHorse13')
            ->assertFailed();

        User::factory()->create(['email' => 'taken@example.test']);
        $this->artisan('advisor:create', ['--name' => 'A Person', '--email' => 'taken@example.test'])->assertFailed();

        $this->assertSame(1, User::count());
    }
}
