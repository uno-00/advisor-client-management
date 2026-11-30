<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

/** One message (+ optional picture) to many clients. Sent only after the advisor confirms. */
class ClientUpdate extends Model
{
    use BelongsToUser;

    /** Same defaults as the database columns. */
    protected $attributes = ['status' => 'draft'];

    protected $fillable = ['subject', 'body', 'image_path', 'image_name', 'image_mime', 'image_size', 'status', 'sent_at'];

    protected function casts(): array
    {
        return ['image_size' => 'integer', 'sent_at' => 'datetime'];
    }

    public function recipients(): BelongsToMany
    {
        return $this->belongsToMany(Client::class, 'client_update_recipients')->withPivot('sent_at');
    }
}
