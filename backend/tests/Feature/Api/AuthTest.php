<?php

namespace Tests\Feature\Api;

use App\Models\AuditLog;
use App\Models\User;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Password;
use Tests\TestCase;

class AuthTest extends TestCase
{
    use RefreshDatabase;

    /** Requests from the React app (a Sanctum "stateful" origin) use the session cookie. */
    private function fromSpa(): static
    {
        return $this->withHeaders(['Origin' => 'http://localhost:5173', 'Referer' => 'http://localhost:5173/']);
    }

    private function advisor(array $attrs = []): User
    {
        return User::factory()->create(array_merge([
            'name' => 'Danina Roselle Matulac',
            'email' => 'danina@example.test',
            'password' => 'CorrectHorse12',
            'agent_code' => 'AGT-1',
        ], $attrs));
    }

    public function test_passwords_are_stored_hashed(): void
    {
        $user = $this->advisor();

        $this->assertNotSame('CorrectHorse12', $user->getRawOriginal('password'));
        $this->assertTrue(Hash::check('CorrectHorse12', $user->getRawOriginal('password')));
    }

    public function test_sign_in_returns_the_advisor_and_starts_a_session(): void
    {
        $this->advisor();

        $this->fromSpa()->postJson('/api/v1/auth/login', ['email' => 'DANINA@example.test', 'password' => 'CorrectHorse12'])
            ->assertOk()
            ->assertJsonPath('data.name', 'Danina Roselle Matulac')
            ->assertJsonPath('data.agentCode', 'AGT-1')
            ->assertJsonMissingPath('data.password');

        $this->assertAuthenticated('web');
        $this->fromSpa()->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.email', 'danina@example.test');
        $this->assertDatabaseHas('audit_logs', ['action' => 'Signed in']);
        $this->assertNotNull(User::first()->last_login_at);
    }

    public function test_wrong_password_unknown_email_and_disabled_account_all_get_the_same_answer(): void
    {
        $this->advisor();
        $this->advisor(['email' => 'off@example.test', 'is_active' => false]);

        $attempts = [
            ['email' => 'danina@example.test', 'password' => 'WrongPass99'],
            ['email' => 'nobody@example.test', 'password' => 'CorrectHorse12'],
            ['email' => 'off@example.test', 'password' => 'CorrectHorse12'],
        ];
        foreach ($attempts as $credentials) {
            $this->fromSpa()->postJson('/api/v1/auth/login', $credentials)
                ->assertStatus(422)
                ->assertJsonPath('code', 'validation_failed')
                ->assertJsonPath('errors.email.0', 'These credentials do not match our records.');
        }
        $this->assertGuest('web');
        $this->assertSame(3, AuditLog::where('action', 'Sign-in failed')->count());
    }

    public function test_sign_in_is_locked_after_five_failed_attempts(): void
    {
        $this->advisor();
        for ($i = 0; $i < 5; $i++) {
            $this->fromSpa()->postJson('/api/v1/auth/login', ['email' => 'danina@example.test', 'password' => 'nope-nope-1']);
        }

        // Even the right password is refused while locked.
        $this->fromSpa()->postJson('/api/v1/auth/login', ['email' => 'danina@example.test', 'password' => 'CorrectHorse12'])
            ->assertStatus(422)
            ->assertJsonPath('errors.email.0', fn (string $m) => str_starts_with($m, 'Too many sign-in attempts'));
        $this->assertGuest('web');
    }

    public function test_login_validates_its_input(): void
    {
        $this->fromSpa()->postJson('/api/v1/auth/login', ['email' => 'not-an-email'])
            ->assertStatus(422)
            ->assertJsonStructure(['message', 'code', 'errors' => ['email', 'password']]);
    }

    public function test_private_routes_need_a_signed_in_user(): void
    {
        $this->fromSpa()->getJson('/api/v1/auth/me')
            ->assertStatus(401)
            ->assertExactJson(['message' => 'You are not signed in.', 'code' => 'unauthenticated']);
        $this->fromSpa()->postJson('/api/v1/auth/logout')->assertStatus(401);
        $this->fromSpa()->putJson('/api/v1/auth/password', [])->assertStatus(401);
    }

    public function test_sign_out_ends_the_session(): void
    {
        $this->advisor();
        $this->fromSpa()->postJson('/api/v1/auth/login', ['email' => 'danina@example.test', 'password' => 'CorrectHorse12'])->assertOk();

        $this->fromSpa()->postJson('/api/v1/auth/logout')->assertNoContent();
        $this->assertGuest('web');
    }

    public function test_a_deactivated_account_is_cut_off_even_with_a_live_session(): void
    {
        $user = $this->advisor();
        $this->actingAs($user, 'web');
        $user->forceFill(['is_active' => false])->save();

        $this->fromSpa()->getJson('/api/v1/auth/me')
            ->assertStatus(403)
            ->assertJsonPath('code', 'account_disabled');
    }

    public function test_forgot_password_gives_the_same_answer_for_any_email_and_links_to_the_react_app(): void
    {
        Notification::fake();
        $user = $this->advisor();

        $known = $this->fromSpa()->postJson('/api/v1/auth/forgot-password', ['email' => 'danina@example.test'])->assertStatus(202);
        $unknown = $this->fromSpa()->postJson('/api/v1/auth/forgot-password', ['email' => 'nobody@example.test'])->assertStatus(202);
        $this->assertSame($known->json(), $unknown->json());

        Notification::assertSentTo($user, ResetPassword::class, function (ResetPassword $n) use ($user) {
            $url = $n->toMail($user)->actionUrl;

            return str_starts_with($url, 'http://localhost:5173/reset-password?') && str_contains($url, 'token=');
        });
    }

    public function test_reset_password_with_a_valid_token(): void
    {
        $user = $this->advisor();
        $token = Password::createToken($user);

        $this->fromSpa()->postJson('/api/v1/auth/reset-password', [
            'token' => $token, 'email' => 'danina@example.test', 'password' => 'NewSecret2026', 'password_confirmation' => 'NewSecret2026',
        ])->assertOk();
        $this->assertTrue(Hash::check('NewSecret2026', $user->fresh()->password));

        $this->fromSpa()->postJson('/api/v1/auth/reset-password', [
            'token' => 'wrong', 'email' => 'danina@example.test', 'password' => 'Another2026x', 'password_confirmation' => 'Another2026x',
        ])->assertStatus(422)->assertJsonPath('code', 'validation_failed');
    }

    public function test_change_password_checks_the_current_one_and_the_strength_rules(): void
    {
        $user = $this->advisor();
        $this->actingAs($user, 'web');

        $this->fromSpa()->putJson('/api/v1/auth/password', ['current_password' => 'wrong', 'password' => 'NewSecret2026', 'password_confirmation' => 'NewSecret2026'])
            ->assertStatus(422)->assertJsonPath('errors.current_password.0', 'Your current password is incorrect.');

        $this->fromSpa()->putJson('/api/v1/auth/password', ['current_password' => 'CorrectHorse12', 'password' => 'short', 'password_confirmation' => 'short'])
            ->assertStatus(422)->assertJsonStructure(['errors' => ['password']]);

        $this->fromSpa()->putJson('/api/v1/auth/password', ['current_password' => 'CorrectHorse12', 'password' => 'onlyletterslong', 'password_confirmation' => 'onlyletterslong'])
            ->assertStatus(422)->assertJsonStructure(['errors' => ['password']]);

        $this->fromSpa()->putJson('/api/v1/auth/password', ['current_password' => 'CorrectHorse12', 'password' => 'NewSecret2026', 'password_confirmation' => 'NewSecret2026'])
            ->assertOk();
        $this->assertTrue(Hash::check('NewSecret2026', $user->fresh()->password));
    }
}
