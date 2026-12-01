<?php

namespace App\Models;

// use Illuminate\Contracts\Auth\MustVerifyEmail;
use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;

/** The advisor. Accounts are created with `php artisan advisor:create` (there is no public sign-up). */
#[Fillable(['name', 'email', 'password', 'role', 'agent_code', 'phone', 'agency', 'license_no', 'is_active'])]
#[Hidden(['password', 'remember_token', 'two_factor_secret', 'two_factor_recovery_codes'])]
class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasFactory, Notifiable;

    /** Same defaults as the database columns. */
    protected $attributes = [
        'role' => 'Financial Advisor', 'is_active' => true,
        'two_factor_secret' => null, 'two_factor_recovery_codes' => null, 'two_factor_confirmed_at' => null, 'two_factor_last_step' => null,
    ];

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'last_login_at' => 'datetime',
            'password' => 'hashed', // bcrypt (BCRYPT_ROUNDS)
            'is_active' => 'boolean',
            'two_factor_secret' => 'encrypted',
            'two_factor_recovery_codes' => 'encrypted:array', // SHA-256 hashes of the unused backup codes
            'two_factor_confirmed_at' => 'datetime',
        ];
    }

    /** Two-step sign-in is on (the authenticator app was set up and its first code confirmed). */
    public function hasTwoFactor(): bool
    {
        return $this->two_factor_confirmed_at !== null && $this->two_factor_secret;
    }

    public function settings(): HasOne
    {
        return $this->hasOne(AdvisorSetting::class);
    }

    public function clients(): HasMany
    {
        return $this->hasMany(Client::class);
    }

    public function policies(): HasMany
    {
        return $this->hasMany(Policy::class);
    }

    public function tasks(): HasMany
    {
        return $this->hasMany(Task::class);
    }

    /** Settings row, created with the advisor-confirmed defaults the first time it is needed. */
    public function settingsOrDefault(): AdvisorSetting
    {
        return $this->settings()->firstOrCreate([], [
            'monthly_ape_target_cents' => 0,
            'lapse_threshold_days' => 5,
            'reminder_rules' => AdvisorSetting::DEFAULT_REMINDER_RULES,
        ]);
    }
}
