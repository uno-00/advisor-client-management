<?php

namespace App\Console\Commands;

use App\Models\User;
use App\Support\PasswordRules;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

/**
 * Sets a new password for an existing advisor account (e.g. a forgotten password while email is not set up).
 * The password is typed at a hidden prompt, never on the command line. Other sessions are signed out.
 * Usage:  php artisan advisor:password advisor@example.com
 */
class SetAdvisorPassword extends Command
{
    protected $signature = 'advisor:password {email : The advisor\'s sign-in email}';

    protected $description = 'Set a new password for an advisor account (asks for it securely)';

    public function handle(): int
    {
        $user = User::query()->where('email', Str::lower(trim((string) $this->argument('email'))))->first();
        if (! $user) {
            $this->error('No account with that email.');

            return self::FAILURE;
        }

        $password = (string) $this->secret('New password (at least 10 characters, letters and numbers)');
        $confirm = (string) $this->secret('Repeat the new password');
        $check = Validator::make(['password' => $password, 'password_confirmation' => $confirm], [
            'password' => ['required', 'confirmed', PasswordRules::strong()],
        ]);
        if ($check->fails()) {
            foreach ($check->errors()->all() as $message) {
                $this->error($message);
            }

            return self::FAILURE;
        }

        $user->forceFill(['password' => $password, 'remember_token' => Str::random(60)])->save(); // hashed by the model cast
        DB::table(config('session.table', 'sessions'))->where('user_id', $user->id)->delete();

        $this->info("Password updated for {$user->email}. You can now sign in.");

        return self::SUCCESS;
    }
}
