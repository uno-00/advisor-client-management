<?php

namespace App\Services;

use App\Models\Activity;
use App\Models\User;

/** The dashboard's "Recent activities" and each client's timeline (port of the mock pushActivity). */
final class ActivityFeed
{
    /** @param 'client'|'policy'|'task'|'email'|'payment'|'pipeline' $type */
    public static function push(User $user, string $type, string $message, ?int $clientId = null): void
    {
        $a = new Activity(['client_id' => $clientId, 'type' => $type, 'message' => mb_substr($message, 0, 255)]);
        $a->user_id = $user->id;
        $a->save();
    }

    /** @return array{id: string, type: string, message: string, clientId?: string, timestamp: string} */
    public static function present(Activity $a): array
    {
        return array_filter([
            'id' => (string) $a->id,
            'type' => $a->type,
            'message' => $a->message,
            'clientId' => $a->client_id ? (string) $a->client_id : null,
            'timestamp' => $a->created_at?->toIso8601String(),
        ], fn ($v) => $v !== null);
    }
}
