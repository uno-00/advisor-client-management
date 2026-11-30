<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Daily unit price (NAVPU) of a PRULink Peso Fund (public data, shared by all advisors). */
class FundPrice extends Model
{
    protected $attributes = ['source' => 'website'];

    protected $fillable = ['fund_key', 'fund_name', 'risk_class', 'position', 'price_date', 'unit_price', 'daily_change_pct', 'source'];

    protected function casts(): array
    {
        return ['price_date' => 'date', 'unit_price' => 'decimal:5', 'daily_change_pct' => 'decimal:2'];
    }
}
