<?php

namespace App\Console\Commands;

use App\Models\User;
use App\Services\AuditLogger;
use App\Services\TwoFactorService;
use Illuminate\Console\Command;
use Illuminate\Support\Str;

/**
 * Emergency: turns off two-step sign-in for an account (lost phone AND lost backup codes). Only someone with server
 * access (SSH) can run it. Sign in with the password, then set two-step up again in Settings → Security.
 * Usage:  php artisan advisor:two-factor-off advisor@example.com
 */
class TurnOffTwoFactor extends Command
{
    protected $signature = 'advisor:two-factor-off {email : The advisor\'s sign-in email}';

    protected $description = 'Turn off two-step sign-in for an account (lost phone and backup codes)';

    public function handle(TwoFactorService $twoFactor, AuditLogger $audit): int
    {
        $user = User::query()->where('email', Str::lower(trim((string) $this->argument('email'))))->first();
        if (! $user) {
            $this->error('No account with that email.');

            return self::FAILURE;
        }
        if (! $user->hasTwoFactor()) {
            $this->info('Two-step sign-in is already off for this account.');

            return self::SUCCESS;
        }
        $twoFactor->turnOff($user);
        $audit->log('Turned off two-step sign-in (server command)', $user->email, $user);
        $this->info("Two-step sign-in is off for {$user->email}. Sign in with the password, then turn it on again in Settings → Security.");

        return self::SUCCESS;
    }
}
