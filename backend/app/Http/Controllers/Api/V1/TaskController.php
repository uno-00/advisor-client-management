<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\TaskService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/** /api/v1/tasks and /api/v1/appointments */
class TaskController extends Controller
{
    private function svc(Request $r): TaskService
    {
        return new TaskService($r->user());
    }

    public function index(Request $r): JsonResponse
    {
        return ApiResponse::success($this->svc($r)->list($r->query()));
    }

    public function store(Request $r): JsonResponse
    {
        return ApiResponse::created(TaskService::present($this->svc($r)->create($r->all())));
    }

    public function complete(Request $r, string $id): JsonResponse
    {
        $s = $this->svc($r);

        return ApiResponse::success(TaskService::present($s->complete($s->find($id))));
    }

    public function reopen(Request $r, string $id): JsonResponse
    {
        $s = $this->svc($r);

        return ApiResponse::success(TaskService::present($s->reopen($s->find($id))));
    }

    public function reschedule(Request $r, string $id): JsonResponse
    {
        $s = $this->svc($r);

        return ApiResponse::success(TaskService::present($s->reschedule($s->find($id), (string) $r->input('dueDate', ''))));
    }

    public function destroy(Request $r, string $id): Response
    {
        $this->svc($r)->find($id)->delete();

        return ApiResponse::noContent();
    }

    public function storeAppointment(Request $r): JsonResponse
    {
        return ApiResponse::created(TaskService::presentAppointment($this->svc($r)->createAppointment($r->all())));
    }

    /** GET /appointments?q= — every appointment (Tasks & Follow-ups shows them next to the tasks). */
    public function appointments(Request $r): JsonResponse
    {
        return ApiResponse::success($this->svc($r)->listAppointments($r->query()));
    }

    /** POST /appointments/{id}/complete — it took place. */
    public function completeAppointment(Request $r, string $id): JsonResponse
    {
        $s = $this->svc($r);

        return ApiResponse::success(TaskService::presentAppointment($s->setAppointmentDone($s->findAppointment($id), true)));
    }

    /** POST /appointments/{id}/reopen */
    public function reopenAppointment(Request $r, string $id): JsonResponse
    {
        $s = $this->svc($r);

        return ApiResponse::success(TaskService::presentAppointment($s->setAppointmentDone($s->findAppointment($id), false)));
    }

    /** POST /appointments/{id}/status — {status: scheduled|done|rescheduled|cancelled|no_show, date?, time?} (date for rescheduled). */
    public function appointmentStatus(Request $r, string $id): JsonResponse
    {
        $s = $this->svc($r);

        return ApiResponse::success(TaskService::presentAppointment($s->setAppointmentStatus($s->findAppointment($id), $r->all())));
    }

    /** DELETE /appointments/{id} — only the advisor's own (others get 404). */
    public function destroyAppointment(Request $r, string $id): Response
    {
        $this->svc($r)->deleteAppointment($id);

        return ApiResponse::noContent();
    }
}
