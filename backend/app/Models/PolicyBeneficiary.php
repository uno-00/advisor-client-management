<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PolicyBeneficiary extends Model
{
    protected $attributes = ['designation' => 'primary', 'irrevocable' => false];

    protected $fillable = ['name', 'relationship', 'birth_date', 'percent', 'designation', 'irrevocable'];

    protected function casts(): array
    {
        return ['percent' => 'integer', 'birth_date' => 'date', 'irrevocable' => 'boolean'];
    }

    public function policy(): BelongsTo
    {
        return $this->belongsTo(Policy::class);
    }
}
