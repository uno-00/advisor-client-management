<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Task extends Model
{
    use BelongsToUser;

    /** Same defaults as the database columns. */
    protected $attributes = ['priority' => 'Medium', 'status' => 'Pending'];

    protected $fillable = ['client_id', 'contact_name', 'title', 'due_date', 'due_time', 'priority', 'status', 'category', 'completed_at'];

    protected function casts(): array
    {
        return ['due_date' => 'date', 'completed_at' => 'datetime'];
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }
}
