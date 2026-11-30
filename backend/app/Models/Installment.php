<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** One premium due date. Paid / partial / overdue are derived from its payments and the date. */
class Installment extends Model
{
    /** Same defaults as the database columns. */
    protected $attributes = ['waived' => false];

    protected $fillable = ['installment_no', 'due_date', 'amount_cents', 'waived'];

    protected function casts(): array
    {
        return ['due_date' => 'date', 'amount_cents' => 'integer', 'waived' => 'boolean'];
    }

    public function policy(): BelongsTo
    {
        return $this->belongsTo(Policy::class);
    }

    public function payments(): HasMany
    {
        return $this->hasMany(Payment::class);
    }

    public function followUps(): HasMany
    {
        return $this->hasMany(LapseFollowUp::class)->latest('created_at');
    }
}
