<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\MorphMany;

/** Money received. Starts unverified; verified payments are accounting records and cannot be deleted. */
class Payment extends Model
{
    protected $fillable = ['paid_on', 'amount_cents', 'method', 'reference', 'verified_at', 'verified_by'];

    protected function casts(): array
    {
        return ['paid_on' => 'date', 'amount_cents' => 'integer', 'verified_at' => 'datetime'];
    }

    public function installment(): BelongsTo
    {
        return $this->belongsTo(Installment::class);
    }

    /** The receipt, if one was uploaded. */
    public function documents(): MorphMany
    {
        return $this->morphMany(Document::class, 'documentable');
    }

    public function isVerified(): bool
    {
        return $this->verified_at !== null;
    }
}
