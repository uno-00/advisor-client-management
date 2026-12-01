<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\AdvisorData;
use App\Services\AuditLogger;
use App\Services\AutomationService;
use App\Services\ClientUpdateService;
use App\Services\ReportService;
use App\Services\SalesService;
use App\Services\ServicingService;
use App\Services\SettingsService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

/** Servicing (reviews, deliveries, after sales), sales (new business, pipeline), client updates, reports and settings. */
class WorkspaceController extends Controller
{
    private function serv(Request $r): ServicingService
    {
        return new ServicingService($r->user());
    }

    private function sales(Request $r): SalesService
    {
        return new SalesService($r->user());
    }

    private function updates(Request $r): ClientUpdateService
    {
        return new ClientUpdateService($r->user(), app(AuditLogger::class));
    }

    private function settings(Request $r): SettingsService
    {
        return new SettingsService($r->user(), app(AuditLogger::class));
    }

    // ---- Policy reviews
    public function reviews(Request $r): JsonResponse
    {
        return ApiResponse::success($this->serv($r)->reviews($r->query()));
    }

    public function createReview(Request $r): JsonResponse
    {
        return ApiResponse::created(['id' => $this->serv($r)->createReview($r->all())]);
    }

    public function scheduleReview(Request $r, string $id): Response
    {
        $this->serv($r)->scheduleReview($id, (string) $r->input('date', ''));

        return ApiResponse::noContent();
    }

    public function completeReview(Request $r, string $id): Response
    {
        $this->serv($r)->completeReview($id, $r->all());

        return ApiResponse::noContent();
    }

    public function skipReview(Request $r, string $id): Response
    {
        $this->serv($r)->skipReview($id, (string) $r->input('reason', ''));

        return ApiResponse::noContent();
    }

    public function reopenReview(Request $r, string $id): Response
    {
        $this->serv($r)->reopenReview($id);

        return ApiResponse::noContent();
    }

    // ---- Policy deliveries
    public function deliveries(Request $r): JsonResponse
    {
        return ApiResponse::success($this->serv($r)->deliveries($r->query()));
    }

    public function scheduleDelivery(Request $r, string $id): Response
    {
        $this->serv($r)->scheduleDelivery($id, $r->all());

        return ApiResponse::noContent();
    }

    public function markDelivered(Request $r, string $id): Response
    {
        $this->serv($r)->markDelivered($id, (string) $r->input('date', ''));

        return ApiResponse::noContent();
    }

    public function attachSigned(Request $r, string $id): Response
    {
        $this->serv($r)->attachSigned($id, $r->all());

        return ApiResponse::noContent();
    }

    // ---- After sales
    public function afterSales(Request $r): JsonResponse
    {
        return ApiResponse::success($this->serv($r)->afterSales($r->query()));
    }

    public function createAfterSale(Request $r): JsonResponse
    {
        return ApiResponse::created(['id' => $this->serv($r)->createAfterSale($r->all())]);
    }

    public function completeAfterSale(Request $r, string $id): Response
    {
        $this->serv($r)->completeAfterSale($id, $r->input('notes'));

        return ApiResponse::noContent();
    }

    public function reopenAfterSale(Request $r, string $id): Response
    {
        $this->serv($r)->reopenAfterSale($id);

        return ApiResponse::noContent();
    }

    public function removeAfterSale(Request $r, string $id): Response
    {
        $this->serv($r)->removeAfterSale($id);

        return ApiResponse::noContent();
    }

    // ---- New business
    public function cases(Request $r): JsonResponse
    {
        return ApiResponse::success($this->sales($r)->cases($r->query()));
    }

    public function createCase(Request $r): JsonResponse
    {
        return ApiResponse::created(['id' => $this->sales($r)->createCase($r->all())]);
    }

    public function setStage(Request $r, string $id): Response
    {
        $this->sales($r)->setStage($id, (string) $r->input('stage', ''));

        return ApiResponse::noContent();
    }

    public function toggleRequirement(Request $r, string $id, string $requirementId): Response
    {
        $this->sales($r)->toggleRequirement($id, $requirementId);

        return ApiResponse::noContent();
    }

    public function setMedical(Request $r, string $id): Response
    {
        $this->sales($r)->setMedicalRequired($id, $r->boolean('required'));

        return ApiResponse::noContent();
    }

    // ---- Pipeline
    public function opportunities(Request $r): JsonResponse
    {
        return ApiResponse::success($this->sales($r)->opportunities());
    }

    public function createOpportunity(Request $r): JsonResponse
    {
        return ApiResponse::created(['id' => $this->sales($r)->createOpportunity($r->all())]);
    }

    public function moveOpportunity(Request $r, string $id): Response
    {
        $this->sales($r)->move($id, (string) $r->input('stage', ''), $r->input('reason'));

        return ApiResponse::noContent();
    }

    public function removeOpportunity(Request $r, string $id): Response
    {
        $this->sales($r)->removeOpportunity($id);

        return ApiResponse::noContent();
    }

    // ---- Client updates
    public function clientUpdates(Request $r): JsonResponse
    {
        return ApiResponse::success($this->updates($r)->list());
    }

    public function saveClientUpdate(Request $r): JsonResponse
    {
        $s = $this->updates($r);

        return ApiResponse::success($s->present($s->save($r->all())));
    }

    public function sendClientUpdate(Request $r, string $id): JsonResponse
    {
        $s = $this->updates($r);

        return ApiResponse::success($s->present($s->send($s->find($id), $r->input('confirmed') === true)));
    }

    public function removeClientUpdate(Request $r, string $id): Response
    {
        $s = $this->updates($r);
        $s->remove($s->find($id));

        return ApiResponse::noContent();
    }

    /** The update's picture, only for its owner. */
    public function clientUpdateImage(Request $r, string $id): StreamedResponse
    {
        $u = $this->updates($r)->find($id);
        abort_unless($u->image_path && Storage::disk('local')->exists($u->image_path), 404);

        return Storage::disk('local')->response($u->image_path, $u->image_name, ['Content-Type' => $u->image_mime, 'Cache-Control' => 'private, max-age=3600', 'X-Content-Type-Options' => 'nosniff']);
    }

    // ---- Reports
    public function report(Request $r): JsonResponse
    {
        return ApiResponse::success((new ReportService(new AdvisorData($r->user())))->overview((int) $r->query('months', 6)));
    }

    // ---- Settings
    public function getSettings(Request $r): JsonResponse
    {
        return ApiResponse::success($this->settings($r)->get());
    }

    public function updateProfile(Request $r): Response
    {
        $this->settings($r)->updateProfile($r->all());

        return ApiResponse::noContent();
    }

    public function updateAutomation(Request $r): Response
    {
        $this->settings($r)->updateAutomation($r->all());

        return ApiResponse::noContent();
    }

    /** GET /settings/automation/status — paused flag and the last run's summary. */
    public function automationStatus(Request $r): JsonResponse
    {
        return ApiResponse::success([
            'paused' => (bool) $r->user()->settingsOrDefault()->automation_paused,
            'lastRun' => AutomationService::lastRun($r->user()),
        ]);
    }

    /** POST /settings/automation/run — "Run now" (same as the hourly job; repeating it creates nothing twice). */
    public function runAutomation(Request $r): JsonResponse
    {
        $summary = (new AutomationService($r->user()))->run();
        app(AuditLogger::class)->log('Ran automation now', "{$summary['drafts']} drafts, {$summary['tasks']} tasks", $r->user());

        return ApiResponse::success($summary);
    }

    /** POST /settings/automation/pause {paused} — the global switch; nothing is prepared or sent while paused. */
    public function pauseAutomation(Request $r): Response
    {
        $paused = filter_var($r->input('paused'), FILTER_VALIDATE_BOOLEAN);
        $r->user()->settingsOrDefault()->update(['automation_paused' => $paused]);
        app(AuditLogger::class)->log($paused ? 'Paused automation' : 'Resumed automation', null, $r->user());

        return ApiResponse::noContent();
    }

    public function updatePlanCharges(Request $r): Response
    {
        $this->settings($r)->updatePlanCharges((array) $r->input('planCharges', []));

        return ApiResponse::noContent();
    }

    public function updateTarget(Request $r): Response
    {
        $this->settings($r)->updateTarget($r->input('monthlyApeCents'));

        return ApiResponse::noContent();
    }

    public function imports(Request $r): JsonResponse
    {
        return ApiResponse::success($this->settings($r)->imports());
    }

    public function previewImport(Request $r): JsonResponse
    {
        return ApiResponse::success($this->settings($r)->preview((array) $r->input('rows', [])));
    }

    public function runImport(Request $r): JsonResponse
    {
        return ApiResponse::created(SettingsService::presentImport($this->settings($r)->runImport((string) $r->input('fileName', ''), (array) $r->input('rows', []))));
    }

    public function backups(Request $r): JsonResponse
    {
        return ApiResponse::success($this->settings($r)->backups());
    }

    public function createBackup(Request $r): JsonResponse
    {
        return ApiResponse::created($this->settings($r)->createBackup());
    }

    public function audit(Request $r): JsonResponse
    {
        return ApiResponse::success($this->settings($r)->audit());
    }
}
