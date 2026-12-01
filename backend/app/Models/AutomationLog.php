<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;

/** Something the daily automation created (draft, task, sent scheduled email…); its subject_key is unique per advisor. */
class AutomationLog extends Model
{
    use BelongsToUser;

    public const UPDATED_AT = null;

    protected $fillable = ['rule', 'subject_key', 'outcome', 'detail'];
}
