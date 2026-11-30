<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A call/SMS/email/visit about an unpaid premium. Flag only: never changes the policy (BR-SAFE-01). */
class LapseFollowUp extends Model
{
    public const UPDATED_AT = null;

    protected $fillable = ['user_id', 'channel', 'note', 'promised_date'];

    protected function casts(): array
    {
        return ['promised_date' => 'date'];
    }

    public function installment(): BelongsTo
    {
        return $this->belongsTo(Installment::class);
    }
}
