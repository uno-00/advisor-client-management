<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\AuditLogger;
use App\Services\FundPriceService;
use App\Services\PaymentService;
use App\Services\PolicyImportService;
use App\Services\PolicyService;
use App\Support\ApiResponse;
use App\Support\Paging;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/** /api/v1/policies and /api/v1/payments — limited to the signed-in advisor's own records. */
class PolicyController extends Controller
{
    private function svc(Request $r): PolicyService
    {
        return new PolicyService($r->user());
    }

    private function pay(Request $r): PaymentService
    {
        return new PaymentService($r->user(), app(AuditLogger::class));
    }

    public function index(Request $r): JsonResponse
    {
        $page = Paging::slice($this->svc($r)->filteredRows($r->query()), $r->query('page'), $r->query('perPage'));

        return ApiResponse::success($page['data'], 200, $page['meta']);
    }

    public function all(Request $r): JsonResponse
    {
        return ApiResponse::success($this->svc($r)->filteredRows($r->query()));
    }

    public function owners(Request $r): JsonResponse
    {
        return ApiResponse::success($this->svc($r)->owners());
    }

    public function show(Request $r, string $id): JsonResponse
    {
        $s = $this->svc($r);

        return ApiResponse::success($s->detail($s->find($id)));
    }

    public function store(Request $r): JsonResponse
    {
        return ApiResponse::created(['id' => (string) $this->svc($r)->create($r->all())->id]);
    }

    /** POST /policies/import — saves a Policy Information Report the advisor reviewed (client + policy, one transaction). */
    public function import(Request $r): JsonResponse
    {
        $result = (new PolicyImportService($r->user(), $this->svc($r)))->import($r->all());
        app(AuditLogger::class)->log('Imported policy report', (string) $r->input('policy.policyNumber'), $r->user());

        return ApiResponse::success($result, $result['policyCreated'] ? 201 : 200);
    }

    public function update(Request $r, string $id): JsonResponse
    {
        $s = $this->svc($r);
        $s->update($s->find($id), $r->all());

        return ApiResponse::success(['id' => $id]);
    }

    public function changeStatus(Request $r, string $id): JsonResponse
    {
        $s = $this->svc($r);

        return ApiResponse::success(['status' => $s->changeStatus($s->find($id), $r->all())]);
    }

    public function addDocument(Request $r, string $id): JsonResponse
    {
        $s = $this->svc($r);

        return ApiResponse::created($s->addDocument($s->find($id), $r->all()));
    }

    public function removeDocument(Request $r, string $id, string $documentId): Response
    {
        $s = $this->svc($r);
        $s->removeDocument($s->find($id), $documentId);

        return ApiResponse::noContent();
    }

    // ---- PRULink Peso Fund prices (public, daily)

    /** GET /fund-prices — refreshes from the website when the last check is a few hours old. */
    public function fundPrices(FundPriceService $prices): JsonResponse
    {
        $prices->refreshIfStale();

        return ApiResponse::success($prices->overview());
    }

    /** POST /fund-prices/refresh — "Update now". */
    public function refreshFundPrices(FundPriceService $prices): JsonResponse
    {
        $prices->refresh();

        return ApiResponse::success($prices->overview());
    }

    // ---- payments

    public function payments(Request $r): JsonResponse
    {
        $page = Paging::slice($this->pay($r)->filteredRows($r->query()), $r->query('page'), $r->query('perPage'));

        return ApiResponse::success($page['data'], 200, $page['meta']);
    }

    public function paymentsAll(Request $r): JsonResponse
    {
        return ApiResponse::success($this->pay($r)->filteredRows($r->query()));
    }

    public function paymentsSummary(Request $r): JsonResponse
    {
        return ApiResponse::success($this->pay($r)->summary());
    }

    public function recordPayment(Request $r, string $installmentId): JsonResponse
    {
        $s = $this->pay($r);

        return ApiResponse::created(PaymentService::presentPayment($s->record($s->findInstallment($installmentId), $r->all())));
    }

    public function verifyPayment(Request $r, string $installmentId, string $paymentId): Response
    {
        $s = $this->pay($r);
        $s->verify($s->findInstallment($installmentId), $paymentId);

        return ApiResponse::noContent();
    }

    public function removePayment(Request $r, string $installmentId, string $paymentId): Response
    {
        $s = $this->pay($r);
        $s->remove($s->findInstallment($installmentId), $paymentId);

        return ApiResponse::noContent();
    }
}
