<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AfterSale extends Model
{
    use BelongsToUser;

    protected $table = 'after_sales';

    /** Same defaults as the database columns. */
    protected $attributes = ['status' => 'open', 'stage' => 'initial_email'];

    /** `status` (open | done) follows `stage`: done exactly when the stage is "completed". */
    protected $fillable = ['client_id', 'policy_id', 'type', 'status', 'stage', 'due_date', 'completed_date', 'notes'];

    protected function casts(): array
    {
        return ['due_date' => 'date', 'completed_date' => 'date'];
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }

    public function policy(): BelongsTo
    {
        return $this->belongsTo(Policy::class);
    }
}
