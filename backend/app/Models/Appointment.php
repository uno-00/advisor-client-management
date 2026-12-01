<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Appointment extends Model
{
    use BelongsToUser;

    protected $fillable = ['client_id', 'contact_name', 'type', 'title', 'date', 'time', 'detail'];

    protected function casts(): array
    {
        return ['date' => 'date', 'completed_at' => 'datetime'];
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }
}
