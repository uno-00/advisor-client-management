<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** The "Recent activities" feed. */
class Activity extends Model
{
    use BelongsToUser;

    public const UPDATED_AT = null;

    protected $fillable = ['client_id', 'type', 'message'];

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }
}
