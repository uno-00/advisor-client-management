<?php

namespace App\Services;

use App\Models\User;
use App\Support\Errors;
use App\Support\Totp;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Cookie;
use Throwable;

/**
 * Two-step sign-in with an authenticator app. Turning it on: start() makes a secret (shown as a QR code), confirm()
 * checks the first code and returns 10 one-time backup codes (shown once; only their hashes are kept). Signing in:
 * after the password, a 6-digit code or a backup code. A device can be trusted for 30 days (an encrypted cookie
 * tied to this account, its two-step setup and its password — changing either asks again everywhere).
 */
final class TwoFactorService
{
    public const TRUST_COOKIE = 'advisordesk_device';

    public const TRUST_DAYS = 30;

    private const CODES = 10;

    public function __construct(private readonly AuditLogger $audit) {}

    public function status(User $u): array
    {
        return [
            'enabled' => $u->hasTwoFactor(),
            'confirmedAt' => $u->two_factor_confirmed_at?->toIso8601String(),
            'recoveryCodesLeft' => $u->hasTwoFactor() ? count($u->two_factor_recovery_codes ?? []) : 0,
        ];
    }

    /** Step 1 of turning it on: a new secret for the authenticator app (not active until confirmed). */
    public function start(User $u, string $password): array
    {
        $this->checkPassword($u, $password);
        if ($u->hasTwoFactor()) {
            Errors::fail('password', 'Two-step sign-in is already on. Turn it off first to set up a new phone.');
        }
        $secret = Totp::newSecret();
        $u->forceFill(['two_factor_secret' => $secret, 'two_factor_recovery_codes' => null, 'two_factor_confirmed_at' => null, 'two_factor_last_step' => null])->save();

        return ['secret' => $secret, 'otpauthUrl' => Totp::uri($secret, $u->email)];
    }

    /** Step 2: the first code from the app turns it on; returns the backup codes (shown only now). */
    public function confirm(User $u, string $code): array
    {
        if ($u->hasTwoFactor()) {
            Errors::fail('code', 'Two-step sign-in is already on.');
        }
        if (! $u->two_factor_secret) {
            Errors::fail('code', 'Start the setup again.');
        }
        $step = Totp::verify($u->two_factor_secret, $code);
        if ($step === null) {
            Errors::fail('code', 'That code is not right. Check that the phone’s time is correct and type the newest code.');
        }
        $codes = $this->newCodes();
        $u->forceFill(['two_factor_confirmed_at' => now(), 'two_factor_last_step' => $step, 'two_factor_recovery_codes' => $this->hashes($codes)])->save();
        $this->audit->log('Turned on two-step sign-in', $u->email, $u);

        return ['recoveryCodes' => $codes];
    }

    public function newRecoveryCodes(User $u, string $password): array
    {
        $this->checkPassword($u, $password);
        if (! $u->hasTwoFactor()) {
            Errors::fail('password', 'Two-step sign-in is off.');
        }
        $codes = $this->newCodes();
        $u->forceFill(['two_factor_recovery_codes' => $this->hashes($codes)])->save();
        $this->audit->log('Made new two-step backup codes', $u->email, $u);

        return ['recoveryCodes' => $codes];
    }

    public function disable(User $u, string $password): void
    {
        $this->checkPassword($u, $password);
        $this->turnOff($u);
        $this->audit->log('Turned off two-step sign-in', $u->email, $u);
    }

    /** Used by the emergency command too (lost phone and backup codes). */
    public function turnOff(User $u): void
    {
        $u->forceFill(['two_factor_secret' => null, 'two_factor_recovery_codes' => null, 'two_factor_confirmed_at' => null, 'two_factor_last_step' => null])->save();
    }

    /**
     * Checks a sign-in code: a 6-digit app code, or a backup code (used up). Returns 'app' or 'backup', or null.
     */
    public function check(User $u, ?string $code, ?string $recoveryCode): ?string
    {
        if ($code !== null && $code !== '') {
            $step = Totp::verify((string) $u->two_factor_secret, $code, $u->two_factor_last_step);
            if ($step === null) {
                return null;
            }
            $u->forceFill(['two_factor_last_step' => $step])->save();

            return 'app';
        }
        $given = $this->normalise((string) $recoveryCode);
        if ($given === '') {
            return null;
        }
        $hashes = $u->two_factor_recovery_codes ?? [];
        foreach ($hashes as $i => $h) {
            if (hash_equals($h, hash('sha256', $given))) {
                unset($hashes[$i]);
                $u->forceFill(['two_factor_recovery_codes' => array_values($hashes)])->save();

                return 'backup';
            }
        }

        return null;
    }

    // ---------------------------------------------------------------- trusted devices

    public function trustCookie(User $u): Cookie
    {
        $value = Crypt::encryptString(json_encode(['u' => $u->id, 'f' => $this->fingerprint($u), 'e' => now()->addDays(self::TRUST_DAYS)->timestamp]));

        return cookie(self::TRUST_COOKIE, $value, self::TRUST_DAYS * 24 * 60, '/', null, config('session.secure'), true, false, 'lax');
    }

    public function isTrusted(Request $r, User $u): bool
    {
        $raw = $r->cookie(self::TRUST_COOKIE);
        if (! is_string($raw) || $raw === '') {
            return false;
        }
        try {
            $d = json_decode(Crypt::decryptString($raw), true);
        } catch (Throwable) {
            return false;
        }

        return is_array($d) && ($d['u'] ?? null) === $u->id && hash_equals($this->fingerprint($u), (string) ($d['f'] ?? '')) && (int) ($d['e'] ?? 0) > now()->timestamp;
    }

    /** Changes when two-step is set up again or the password changes, so old trusted devices must use a code again. */
    private function fingerprint(User $u): string
    {
        return substr(hash('sha256', $u->id.'|'.$u->two_factor_confirmed_at?->timestamp.'|'.$u->getAuthPassword()), 0, 32);
    }

    // ---------------------------------------------------------------- helpers

    private function checkPassword(User $u, string $password): void
    {
        if ($password === '' || ! Hash::check($password, $u->getAuthPassword())) {
            Errors::fail('password', 'Your password is incorrect.');
        }
    }

    /** @return array<int, string> e.g. "k4p9x-2m7qd" */
    private function newCodes(): array
    {
        $alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'; // no 0/o, 1/l/i
        $codes = [];
        while (count($codes) < self::CODES) {
            $c = '';
            for ($i = 0; $i < 10; $i++) {
                $c .= $alphabet[random_int(0, strlen($alphabet) - 1)];
            }
            $codes[] = substr($c, 0, 5).'-'.substr($c, 5);
        }

        return $codes;
    }

    private function hashes(array $codes): array
    {
        return array_map(fn ($c) => hash('sha256', $this->normalise($c)), $codes);
    }

    private function normalise(string $code): string
    {
        return Str::lower(preg_replace('/[^a-zA-Z0-9]/', '', $code));
    }
}
