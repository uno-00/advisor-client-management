<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class NewBusinessCase extends Model
{
    use BelongsToUser;

    /** Same defaults as the database columns. */
    protected $attributes = ['stage' => 'submitted'];

    protected $fillable = ['client_id', 'product_name', 'product_type', 'ape_cents', 'stage', 'submitted_date', 'notes'];

    protected function casts(): array
    {
        return ['ape_cents' => 'integer', 'submitted_date' => 'date'];
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }

    public function requirements(): HasMany
    {
        return $this->hasMany(NewBusinessRequirement::class, 'case_id');
    }
}
