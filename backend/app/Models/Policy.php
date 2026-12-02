<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\MorphMany;

/** A policy owned by one client. Never deleted: closed policies are cancelled / surrendered / matured / declined. */
class Policy extends Model
{
    use BelongsToUser;

    /** In force or reinstated: counted in totals, anniversaries and premium tracking (BR-POL-04). */
    public const ACTIVE_STATUSES = ['in_force', 'reinstated'];

    /** Same defaults as the database columns. */
    protected $attributes = ['status' => 'in_force', 'insured_relationship' => 'self', 'currency' => 'PHP', 'premium_status' => 'premium_paying'];

    protected $fillable = [
        'client_id', 'policy_number', 'product_name', 'product_type', 'status', 'issue_date', 'premium_cents', 'mode',
        'payment_method', 'sum_assured_cents', 'insured_name', 'insured_relationship', 'insured_birth_date',
        // From the insurer's Policy Information Report
        'plan_code', 'effective_date', 'branch_name', 'currency', 'premium_status', 'non_forfeiture_status', 'dividend_option',
        'accumulated_dividend_cents', 'net_cash_value_cents', 'paid_to_date', 'single_premium_cents', 'values_as_of',
    ];

    protected function casts(): array
    {
        return [
            'issue_date' => 'date',
            'insured_birth_date' => 'date',
            'premium_cents' => 'integer',
            'sum_assured_cents' => 'integer',
            'effective_date' => 'date',
            'paid_to_date' => 'date',
            'values_as_of' => 'date',
            'accumulated_dividend_cents' => 'integer',
            'net_cash_value_cents' => 'integer',
            'single_premium_cents' => 'integer',
        ];
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }

    public function beneficiaries(): HasMany
    {
        return $this->hasMany(PolicyBeneficiary::class);
    }

    /** Rider lines (the base plan is the policy itself). */
    public function riders(): HasMany
    {
        return $this->hasMany(PolicyRider::class)->orderBy('id');
    }

    /** Fund details of an investment-linked policy. */
    public function funds(): HasMany
    {
        return $this->hasMany(PolicyFund::class)->orderBy('id');
    }

    /** Fund details of every Policy Information Report imported for this policy, oldest first. */
    public function fundSnapshots(): HasMany
    {
        return $this->hasMany(PolicyFundSnapshot::class)->orderBy('as_of');
    }

    public function events(): HasMany
    {
        return $this->hasMany(PolicyEvent::class)->latest('created_at');
    }

    public function installments(): HasMany
    {
        return $this->hasMany(Installment::class)->orderBy('due_date');
    }

    public function documents(): MorphMany
    {
        return $this->morphMany(Document::class, 'documentable');
    }

    public function isActive(): bool
    {
        return in_array($this->status, self::ACTIVE_STATUSES, true);
    }

    /**
     * Premiums are still expected: an active policy that is not fully paid, not premium-waived and not single pay.
     * Only these get a premium schedule, premium reminders and Anticipated Lapses.
     */
    public function owesPremiums(): bool
    {
        return $this->isActive() && $this->mode !== 'single' && ! in_array($this->premium_status, ['fully_paid', 'waived'], true);
    }
}
