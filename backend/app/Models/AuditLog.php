<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Security-relevant actions (sign-ins, approvals, exports, imports…). Append-only. */
class AuditLog extends Model
{
    public const UPDATED_AT = null;

    protected $fillable = ['user_id', 'action', 'target', 'ip_address', 'user_agent'];
}
