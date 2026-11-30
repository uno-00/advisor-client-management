<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One fund of an investment-linked policy, as of its price date (from the insurer's report). */
class PolicyFund extends Model
{
    protected $fillable = ['fund_name', 'unit_balance', 'unit_price', 'price_date', 'fund_value_cents'];

    protected function casts(): array
    {
        return ['unit_balance' => 'decimal:4', 'unit_price' => 'decimal:4', 'price_date' => 'date', 'fund_value_cents' => 'integer'];
    }

    public function policy(): BelongsTo
    {
        return $this->belongsTo(Policy::class);
    }
}
