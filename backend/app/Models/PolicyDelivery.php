<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\MorphMany;

class PolicyDelivery extends Model
{
    /** Same defaults as the database columns. */
    protected $attributes = ['status' => 'for_delivery', 'method' => 'in_person'];

    protected $fillable = ['status', 'method', 'scheduled_date', 'delivered_date', 'notes'];

    protected function casts(): array
    {
        return ['scheduled_date' => 'date', 'delivered_date' => 'date'];
    }

    public function policy(): BelongsTo
    {
        return $this->belongsTo(Policy::class);
    }

    /** The signed acknowledgement. */
    public function documents(): MorphMany
    {
        return $this->morphMany(Document::class, 'documentable');
    }
}
