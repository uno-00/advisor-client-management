<?php

namespace App\Console\Commands;

use App\Models\User;
use App\Support\PasswordRules;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

/**
 * Creates the advisor's sign-in account (there is no public sign-up page).
 * The password is typed at a hidden prompt — never passed on the command line, so it can't end up in
 * shell history. Usage:  php artisan advisor:create
 */
class CreateAdvisor extends Command
{
    protected $signature = 'advisor:create
        {--name= : Full name, e.g. "Danina Roselle Matulac"}
        {--email= : Sign-in email}
        {--agent-code= : Agent code (optional)}';

    protected $description = 'Create an advisor sign-in account (asks for the password securely)';

    public function handle(): int
    {
        $name = trim((string) ($this->option('name') ?: $this->ask('Full name')));
        $email = Str::lower(trim((string) ($this->option('email') ?: $this->ask('Email'))));
        $agentCode = $this->option('agent-code');

        $details = Validator::make(['name' => $name, 'email' => $email, 'agent_code' => $agentCode], [
            'name' => ['required', 'string', 'min:2', 'max:80'],
            'email' => ['required', 'email', 'max:254', 'unique:users,email'],
            'agent_code' => ['nullable', 'string', 'max:30'],
        ]);
        if ($details->fails()) {
            foreach ($details->errors()->all() as $message) {
                $this->error($message);
            }

            return self::FAILURE;
        }

        $password = (string) $this->secret('Password (at least 10 characters, letters and numbers)');
        $confirm = (string) $this->secret('Repeat the password');

        $check = Validator::make(['password' => $password, 'password_confirmation' => $confirm], [
            'password' => ['required', 'confirmed', PasswordRules::strong()],
        ]);
        if ($check->fails()) {
            foreach ($check->errors()->all() as $message) {
                $this->error($message);
            }

            return self::FAILURE;
        }

        $user = User::create([
            'name' => $name,
            'email' => $email,
            'password' => $password, // hashed by the model cast
            'agent_code' => $agentCode ?: null,
        ]);
        $user->settingsOrDefault();

        $this->info("Advisor account created for {$user->email}. You can now sign in.");

        return self::SUCCESS;
    }
}
