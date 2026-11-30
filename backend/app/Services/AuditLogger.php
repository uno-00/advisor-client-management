<?php

namespace App\Services;

use App\Models\AuditLog;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/** Writes the Settings → Activity log (sign-ins, approvals, exports…). Never stores passwords or request bodies. */
class AuditLogger
{
    public function __construct(private readonly Request $request) {}

    public function log(string $action, ?string $target = null, ?User $user = null): void
    {
        AuditLog::create([
            'user_id' => $user?->getKey() ?? $this->request->user()?->getKey(),
            'action' => Str::limit($action, 80, ''),
            'target' => $target === null ? null : Str::limit($target, 255, ''),
            'ip_address' => $this->request->ip(),
            'user_agent' => Str::limit((string) $this->request->userAgent(), 255, ''),
        ]);
    }
}
