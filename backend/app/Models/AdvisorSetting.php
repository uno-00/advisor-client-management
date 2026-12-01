<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;

/** One row per advisor: monthly target, anticipated-lapse threshold, reminder timings. */
class AdvisorSetting extends Model
{
    use BelongsToUser;

    /** Same defaults as the database columns. */
    protected $attributes = ['monthly_ape_target_cents' => 0, 'lapse_threshold_days' => 5];

    protected $fillable = ['monthly_ape_target_cents', 'lapse_threshold_days', 'reminder_rules', 'automation_paused', 'plan_charges', 'imap_uidvalidity', 'imap_last_uid', 'imap_checked_at', 'imap_error'];

    /** Advisor-confirmed defaults (Phase 4): birthdays 7/3/0, anniversaries 7/0, premiums 30/15/7/0, reviews 7/1/0, lapse after 5 days. */
    public const DEFAULT_REMINDER_RULES = [
        'birthdays' => ['enabled' => true, 'days' => [7, 3, 0]],
        'anniversaries' => ['enabled' => true, 'days' => [7, 0]],
        'premiumReminders' => ['enabled' => true, 'days' => [30, 15, 7, 0]],
        'policyReviews' => ['enabled' => true, 'days' => [7, 1, 0]],
    ];

    protected function casts(): array
    {
        return [
            'monthly_ape_target_cents' => 'integer',
            'lapse_threshold_days' => 'integer',
            'reminder_rules' => 'array',
            'automation_paused' => 'boolean',
            'imap_uidvalidity' => 'integer',
            'imap_last_uid' => 'integer',
            'imap_checked_at' => 'datetime',
            'plan_charges' => 'array',
        ];
    }
}
