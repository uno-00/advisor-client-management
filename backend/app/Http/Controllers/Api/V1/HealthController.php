<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * GET /api/v1/health — public. Reports whether the API and its database are reachable.
 * 200 when healthy, 503 when the database is down. Never reveals hosts, names or credentials.
 */
class HealthController extends Controller
{
    public function __invoke(): JsonResponse
    {
        $database = 'ok';
        try {
            DB::connection()->select('select 1');
        } catch (Throwable) {
            $database = 'unavailable';
        }

        $healthy = $database === 'ok';

        return ApiResponse::success([
            'status' => $healthy ? 'ok' : 'degraded',
            'app' => config('app.name'),
            'apiVersion' => 'v1',
            'time' => now()->toIso8601String(),
            'timezone' => config('advisordesk.business_timezone'),
            'database' => ['status' => $database, 'driver' => DB::connection()->getDriverName()],
        ], $healthy ? 200 : 503);
    }
}
