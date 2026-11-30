<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ClientTag extends Model
{
    protected $fillable = ['tag'];

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }
}
