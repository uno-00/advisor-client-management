<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Opportunity extends Model
{
    use BelongsToUser;

    /** Same defaults as the database columns. */
    protected $attributes = ['stage' => 'lead', 'probability' => 10];

    protected $fillable = ['client_id', 'title', 'stage', 'expected_premium_cents', 'probability', 'lost_reason'];

    protected function casts(): array
    {
        return ['expected_premium_cents' => 'integer', 'probability' => 'integer'];
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }
}
