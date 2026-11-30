<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\MorphMany;

/** A client or prospect. Archived clients (archived_at) leave lists, KPIs and automation but can be restored. */
class Client extends Model
{
    use BelongsToUser;

    /** Same defaults as the database columns. */
    protected $attributes = ['status' => 'prospect'];

    protected $fillable = [
        'first_name', 'middle_name', 'last_name', 'suffix', 'sex', 'civil_status', 'birth_date', 'email', 'phone',
        'address_line1', 'city', 'province', 'zip', 'mailing_line1', 'mailing_city', 'mailing_province', 'mailing_zip', 'occupation', 'employer', 'income_band', 'status', 'source',
        'client_since', 'last_contacted_at', 'archived_at',
    ];

    /** Never included in API output unless a resource asks for it explicitly. */
    protected $hidden = ['income_band'];

    protected function casts(): array
    {
        return [
            'birth_date' => 'date',
            'client_since' => 'date',
            'last_contacted_at' => 'date',
            'archived_at' => 'datetime',
            'income_band' => 'encrypted', // sensitive (NFR-PRV-01)
        ];
    }

    public function scopeNotArchived(Builder $query): Builder
    {
        return $query->whereNull('archived_at');
    }

    public function tags(): HasMany
    {
        return $this->hasMany(ClientTag::class);
    }

    public function dependents(): HasMany
    {
        return $this->hasMany(Dependent::class);
    }

    public function notes(): HasMany
    {
        return $this->hasMany(ClientNote::class)->latest();
    }

    public function policies(): HasMany
    {
        return $this->hasMany(Policy::class);
    }

    public function documents(): MorphMany
    {
        return $this->morphMany(Document::class, 'documentable');
    }

    public function opportunities(): HasMany
    {
        return $this->hasMany(Opportunity::class);
    }

    public function fullName(): string
    {
        return trim(implode(' ', array_filter([$this->first_name, $this->middle_name, $this->last_name, $this->suffix])));
    }
}
