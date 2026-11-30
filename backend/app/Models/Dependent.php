<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Family member and/or beneficiary. Beneficiary shares per client total at most 100%. */
class Dependent extends Model
{
    /** Same defaults as the database columns. */
    protected $attributes = ['is_beneficiary' => false, 'percent' => 0];

    protected $fillable = ['name', 'relationship', 'birth_date', 'is_beneficiary', 'percent'];

    protected function casts(): array
    {
        return ['birth_date' => 'date', 'is_beneficiary' => 'boolean', 'percent' => 'integer'];
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }
}
