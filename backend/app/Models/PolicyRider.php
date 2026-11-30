<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A rider on a policy, e.g. Total & Permanent Disability (from the plan details of the insurer's report). */
class PolicyRider extends Model
{
    protected $attributes = ['contract_status' => 'in_force', 'premium_status' => 'premium_paying'];

    protected $fillable = ['code', 'description', 'sum_assured_cents', 'contract_status', 'premium_status'];

    protected function casts(): array
    {
        return ['sum_assured_cents' => 'integer'];
    }

    public function policy(): BelongsTo
    {
        return $this->belongsTo(Policy::class);
    }
}
