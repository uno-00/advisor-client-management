<?php

namespace Tests\Feature\Api;

use App\Models\AuditLog;
use App\Models\User;
use App\Services\TwoFactorService;
use App\Support\Totp;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** Two-step sign-in with an authenticator app, backup codes, trusted devices (30 days) and the emergency command. */
class TwoFactorTest extends TestCase
{
    use RefreshDatabase;

    private const PASSWORD = 'CorrectHorse12';

    private function fromSpa(): static
    {
        return $this->withCredentials()->withHeaders(['Origin' => 'http://localhost:5173', 'Referer' => 'http://localhost:5173/']);
    }

    private function advisor(): User
    {
        return User::factory()->create(['email' => 'danina@example.test', 'password' => self::PASSWORD])->fresh();
    }

    private function nowCode(string $secret): string
    {
        return Totp::code($secret, intdiv(now()->timestamp, Totp::PERIOD));
    }

    /** Turns two-step on through the Settings endpoints; returns [secret, backup codes]. */
    private function turnOn(User $u): array
    {
        $this->actingAs($u->fresh());
        $this->fromSpa()->postJson('/api/v1/auth/two-factor/setup', ['password' => 'wrong'])->assertUnprocessable()->assertJsonValidationErrors('password');
        $setup = $this->fromSpa()->postJson('/api/v1/auth/two-factor/setup', ['password' => self::PASSWORD])->assertOk()->json('data');
        $this->assertStringStartsWith('otpauth://totp/AdvisorDesk%3Adanina%40example.test?secret='.$setup['secret'], $setup['otpauthUrl']);
        $this->assertFalse($u->fresh()->hasTwoFactor()); // not on until the first code is confirmed
        $this->fromSpa()->postJson('/api/v1/auth/two-factor/confirm', ['code' => '000000'])->assertUnprocessable()->assertJsonValidationErrors('code');
        $codes = $this->fromSpa()->postJson('/api/v1/auth/two-factor/confirm', ['code' => $this->nowCode($setup['secret'])])->assertOk()->json('data.recoveryCodes');
        $this->assertCount(10, $codes);
        $this->assertTrue($u->fresh()->hasTwoFactor());
        // Stored encrypted, never sent to the app.
        $this->assertNotSame($setup['secret'], $u->fresh()->getRawOriginal('two_factor_secret'));
        $this->fromSpa()->getJson('/api/v1/auth/me')->assertJsonPath('data.twoFactorEnabled', true)->assertJsonMissingPath('data.two_factor_secret');
        $this->fromSpa()->getJson('/api/v1/auth/two-factor')->assertJsonPath('data.enabled', true)->assertJsonPath('data.recoveryCodesLeft', 10);
        $this->signOut();

        return [$setup['secret'], $codes];
    }

    private function signOut(): void
    {
        $this->app['auth']->forgetGuards();
        $this->flushSession();
    }

    private function login(): TestResponse
    {
        return $this->fromSpa()->postJson('/api/v1/auth/login', ['email' => 'danina@example.test', 'password' => self::PASSWORD]);
    }

    public function test_the_code_generator_matches_the_standard(): void
    {
        // RFC 6238 test secret ("12345678901234567890"), SHA-1: the 6-digit codes are the last 6 of the RFC's 8.
        $secret = Totp::base32Encode('12345678901234567890');
        $this->assertSame('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', $secret);
        $this->assertSame('12345678901234567890', Totp::base32Decode($secret));
        $this->assertSame('287082', Totp::code($secret, intdiv(59, 30)));
        $this->assertSame('081804', Totp::code($secret, intdiv(1111111109, 30)));
        $this->assertSame('005924', Totp::code($secret, intdiv(1234567890, 30)));
        // ±30 s of clock drift is accepted; older codes and reused steps are not.
        $this->assertSame(37037036, Totp::verify($secret, '081804', null, 1111111109 + 30));
        $this->assertNull(Totp::verify($secret, '081804', null, 1111111109 + 90));
        $this->assertNull(Totp::verify($secret, '081804', 37037036, 1111111109));
        $this->assertNull(Totp::verify($secret, 'abc123', null, 1111111109));
    }

    public function test_sign_in_asks_for_the_app_code_and_can_trust_the_device_for_30_days(): void
    {
        $u = $this->advisor();
        [$secret] = $this->turnOn($u);
        $this->travel(1)->minutes(); // the setup code's time step cannot be used again

        // Password alone does not sign in.
        $this->login()->assertStatus(202)->assertJsonPath('data.twoFactor', true);
        $this->assertGuest('web');
        $this->fromSpa()->getJson('/api/v1/auth/me')->assertUnauthorized();

        $this->fromSpa()->postJson('/api/v1/auth/two-factor-challenge', ['code' => '123456'])->assertUnprocessable()->assertJsonValidationErrors('code');
        $ok = $this->fromSpa()->postJson('/api/v1/auth/two-factor-challenge', ['code' => $this->nowCode($secret), 'trustDevice' => true])
            ->assertOk()->assertJsonPath('data.email', 'danina@example.test');
        $this->assertAuthenticatedAs($u, 'web');
        $trust = $ok->getCookie(TwoFactorService::TRUST_COOKIE)?->getValue();
        $this->assertNotEmpty($trust);
        $this->assertTrue(AuditLog::where('action', 'Signed in (two-step)')->exists());

        // The same code cannot be used again.
        $this->signOut();
        $this->login()->assertStatus(202);
        $this->fromSpa()->postJson('/api/v1/auth/two-factor-challenge', ['code' => $this->nowCode($secret)])->assertUnprocessable();

        // A trusted device signs in with the password only…
        $this->signOut();
        $this->withCookie(TwoFactorService::TRUST_COOKIE, $trust)->login()->assertOk()->assertJsonPath('data.email', 'danina@example.test');

        // …until 30 days have passed,
        $this->signOut();
        $this->travel(31)->days();
        $this->withCookie(TwoFactorService::TRUST_COOKIE, $trust)->login()->assertStatus(202);

        // or the password changes (a new trust is needed everywhere).
        $this->signOut();
        $this->travelBack();
        $u->forceFill(['password' => 'AnotherHorse34'])->save();
        $this->withCookie(TwoFactorService::TRUST_COOKIE, $trust)->fromSpa()->postJson('/api/v1/auth/login', ['email' => 'danina@example.test', 'password' => 'AnotherHorse34'])->assertStatus(202);
        // A made-up cookie is ignored.
        $this->signOut();
        $this->withCookie(TwoFactorService::TRUST_COOKIE, 'forged')->fromSpa()->postJson('/api/v1/auth/login', ['email' => 'danina@example.test', 'password' => 'AnotherHorse34'])->assertStatus(202);
    }

    public function test_backup_codes_work_once_and_can_be_renewed(): void
    {
        $u = $this->advisor();
        [, $codes] = $this->turnOn($u);

        $this->login()->assertStatus(202);
        $this->fromSpa()->postJson('/api/v1/auth/two-factor-challenge', ['recoveryCode' => strtoupper($codes[3])])->assertOk(); // case and dash do not matter
        $this->assertTrue(AuditLog::where('action', 'Signed in with a backup code')->exists());
        $this->fromSpa()->getJson('/api/v1/auth/two-factor')->assertJsonPath('data.recoveryCodesLeft', 9);

        $this->signOut();
        $this->login()->assertStatus(202);
        $this->fromSpa()->postJson('/api/v1/auth/two-factor-challenge', ['recoveryCode' => $codes[3]])->assertUnprocessable()->assertJsonValidationErrors('recoveryCode');
        $this->fromSpa()->postJson('/api/v1/auth/two-factor-challenge', ['recoveryCode' => $codes[4]])->assertOk();

        // New codes replace the old ones.
        $new = $this->fromSpa()->postJson('/api/v1/auth/two-factor/recovery-codes', ['password' => self::PASSWORD])->assertOk()->json('data.recoveryCodes');
        $this->assertCount(10, $new);
        $this->signOut();
        $this->login()->assertStatus(202);
        $this->fromSpa()->postJson('/api/v1/auth/two-factor-challenge', ['recoveryCode' => $codes[5]])->assertUnprocessable();
        $this->fromSpa()->postJson('/api/v1/auth/two-factor-challenge', ['recoveryCode' => $new[0]])->assertOk();
    }

    public function test_guessing_codes_is_stopped_and_the_code_step_times_out(): void
    {
        $u = $this->advisor();
        [$secret] = $this->turnOn($u);
        $this->travel(1)->minutes();

        // No password step first: nothing to answer.
        $this->fromSpa()->postJson('/api/v1/auth/two-factor-challenge', ['code' => $this->nowCode($secret)])->assertStatus(409)->assertJsonPath('code', 'two_factor_expired');

        $this->login()->assertStatus(202);
        for ($i = 0; $i < 5; $i++) {
            $this->fromSpa()->postJson('/api/v1/auth/two-factor-challenge', ['code' => '000000'])->assertUnprocessable();
        }
        $this->fromSpa()->postJson('/api/v1/auth/two-factor-challenge', ['code' => $this->nowCode($secret)])->assertStatus(429)->assertJsonPath('code', 'two_factor_expired');
        $this->assertGuest('web');

        // After the wait, sign in again; a code step left open for over 10 minutes expires.
        $this->travel(6)->minutes();
        $this->login()->assertStatus(202);
        $this->travel(11)->minutes();
        $this->fromSpa()->postJson('/api/v1/auth/two-factor-challenge', ['code' => $this->nowCode($secret)])->assertStatus(409);
        $this->assertGuest('web');
    }

    public function test_turning_it_off_needs_the_password_and_the_server_command_is_the_last_resort(): void
    {
        $u = $this->advisor();
        $this->turnOn($u);

        $this->actingAs($u->fresh());
        $this->fromSpa()->postJson('/api/v1/auth/two-factor/disable', ['password' => 'wrong'])->assertUnprocessable();
        $this->assertTrue($u->fresh()->hasTwoFactor());
        $this->fromSpa()->postJson('/api/v1/auth/two-factor/disable', ['password' => self::PASSWORD])->assertNoContent();
        $this->assertFalse($u->fresh()->hasTwoFactor());
        $this->signOut();
        $this->login()->assertOk()->assertJsonPath('data.twoFactorEnabled', false);

        // Lost phone and backup codes: turned off from the server.
        $this->signOut();
        $this->turnOn($u);
        $this->artisan('advisor:two-factor-off', ['email' => 'DANINA@example.test'])->assertSuccessful();
        $this->assertFalse($u->fresh()->hasTwoFactor());
        $this->assertTrue(AuditLog::where('action', 'Turned off two-step sign-in (server command)')->exists());
        $this->login()->assertOk();
    }
}
