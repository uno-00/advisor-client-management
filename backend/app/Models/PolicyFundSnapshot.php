<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** The fund details of one Policy Information Report (kept for every report, to work out the monthly charges). */
class PolicyFundSnapshot extends Model
{
    protected $fillable = ['as_of', 'paid_to_date', 'total_value_cents', 'funds'];

    protected function casts(): array
    {
        return ['as_of' => 'date', 'paid_to_date' => 'date', 'total_value_cents' => 'integer', 'funds' => 'array'];
    }

    public function policy(): BelongsTo
    {
        return $this->belongsTo(Policy::class);
    }
}
