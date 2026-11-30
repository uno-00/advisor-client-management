<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Private advisor note. Encrypted at rest. */
class ClientNote extends Model
{
    protected $fillable = ['body'];

    protected function casts(): array
    {
        return ['body' => 'encrypted'];
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }
}
