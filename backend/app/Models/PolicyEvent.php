<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Append-only policy history: registration, edits, status changes (with reason), documents. */
class PolicyEvent extends Model
{
    public const UPDATED_AT = null;

    protected $fillable = ['user_id', 'kind', 'message', 'from_status', 'to_status', 'reason'];

    public function policy(): BelongsTo
    {
        return $this->belongsTo(Policy::class);
    }
}
