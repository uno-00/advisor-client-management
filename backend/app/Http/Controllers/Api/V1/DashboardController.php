<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\AdvisorData;
use App\Services\DashboardService;
use App\Services\NotificationService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/** Dashboard, sidebar status, global search and notifications — all computed from the signed-in advisor's data. */
class DashboardController extends Controller
{
    private function dash(Request $r): DashboardService
    {
        return new DashboardService(new AdvisorData($r->user()));
    }

    private function notes(Request $r): NotificationService
    {
        return new NotificationService(new AdvisorData($r->user()));
    }

    public function summary(Request $r): JsonResponse
    {
        return ApiResponse::success($this->dash($r)->summary());
    }

    public function panels(Request $r): JsonResponse
    {
        return ApiResponse::success($this->dash($r)->panels());
    }

    public function charts(Request $r): JsonResponse
    {
        return ApiResponse::success($this->dash($r)->charts());
    }

    public function status(Request $r): JsonResponse
    {
        return ApiResponse::success($this->dash($r)->systemStatus());
    }

    public function search(Request $r): JsonResponse
    {
        return ApiResponse::success($this->dash($r)->search(mb_substr((string) $r->query('q', ''), 0, 100)));
    }

    public function notifications(Request $r): JsonResponse
    {
        return ApiResponse::success($this->notes($r)->list());
    }

    public function markRead(Request $r, string $id): Response
    {
        $this->notes($r)->markRead($id);

        return ApiResponse::noContent();
    }

    public function markAllRead(Request $r): Response
    {
        $this->notes($r)->markAllRead();

        return ApiResponse::noContent();
    }

    public function dismiss(Request $r, string $id): Response
    {
        $this->notes($r)->dismiss($id);

        return ApiResponse::noContent();
    }
}
