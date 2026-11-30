<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;

class Backup extends Model
{
    use BelongsToUser;

    public const UPDATED_AT = null;

    protected $fillable = ['kind', 'size_bytes', 'stored_path'];

    protected $hidden = ['stored_path'];
}
