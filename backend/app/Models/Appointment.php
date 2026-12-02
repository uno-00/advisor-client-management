<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Appointment extends Model
{
    use BelongsToUser;

    /** Same defaults as the database columns. */
    protected $attributes = ['status' => 'scheduled'];

    /** status: scheduled | done | rescheduled | cancelled | no_show. `completed_at` is set while it is closed (done, cancelled, no-show). */
    protected $fillable = ['client_id', 'contact_name', 'type', 'title', 'date', 'time', 'detail', 'status'];

    protected function casts(): array
    {
        return ['date' => 'date', 'completed_at' => 'datetime'];
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }
}
