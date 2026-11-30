<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Checklist item. "required = false" means it doesn't apply (e.g. no medical exam for a healthy client). */
class NewBusinessRequirement extends Model
{
    /** Same defaults as the database columns. */
    protected $attributes = ['required' => true, 'received' => false];

    protected $fillable = ['key', 'label', 'required', 'received', 'received_at'];

    protected function casts(): array
    {
        return ['required' => 'boolean', 'received' => 'boolean', 'received_at' => 'datetime'];
    }

    public function case(): BelongsTo
    {
        return $this->belongsTo(NewBusinessCase::class, 'case_id');
    }
}
