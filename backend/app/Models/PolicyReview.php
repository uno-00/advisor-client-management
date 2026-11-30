<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PolicyReview extends Model
{
    /** Same defaults as the database columns. */
    protected $attributes = ['status' => 'to_schedule'];

    protected $fillable = ['due_date', 'status', 'scheduled_date', 'completed_date', 'outcome', 'notes'];

    protected function casts(): array
    {
        return ['due_date' => 'date', 'scheduled_date' => 'date', 'completed_date' => 'date'];
    }

    public function policy(): BelongsTo
    {
        return $this->belongsTo(Policy::class);
    }
}
