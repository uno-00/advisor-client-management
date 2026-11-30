<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\AuditLogger;
use App\Services\ClientService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/** /api/v1/clients — every action is limited to the signed-in advisor's own clients. */
class ClientController extends Controller
{
    private function svc(Request $r): ClientService
    {
        return new ClientService($r->user());
    }

    public function index(Request $r): JsonResponse
    {
        $page = $this->svc($r)->paginate($this->svc($r)->filteredRows($r->query()), (int) $r->query('page', 1), (int) $r->query('perPage', 25));

        return ApiResponse::success($page['data'], 200, $page['meta']);
    }

    public function all(Request $r): JsonResponse
    {
        return ApiResponse::success($this->svc($r)->filteredRows($r->query()));
    }

    public function tags(Request $r): JsonResponse
    {
        return ApiResponse::success($this->svc($r)->tags());
    }

    public function show(Request $r, string $id): JsonResponse
    {
        $s = $this->svc($r);

        return ApiResponse::success($s->detail($s->find($id)));
    }

    public function store(Request $r): JsonResponse
    {
        $c = $this->svc($r)->create($r->except('allowDuplicate'), $r->boolean('allowDuplicate'));

        return ApiResponse::created(['id' => (string) $c->id]);
    }

    public function quick(Request $r): JsonResponse
    {
        $c = $this->svc($r)->quickCreate($r->all());

        return ApiResponse::created(['id' => (string) $c->id]);
    }

    public function update(Request $r, string $id): JsonResponse
    {
        $s = $this->svc($r);
        $c = $s->find($id);
        $s->update($c, $r->all());

        return ApiResponse::success(['id' => (string) $c->id]);
    }

    public function archive(Request $r, string $id): Response
    {
        $s = $this->svc($r);
        $s->archive($s->find($id), $r->boolean('force'));

        return ApiResponse::noContent();
    }

    public function destroy(Request $r, string $id): Response
    {
        $s = $this->svc($r);
        $name = $s->destroy($s->find($id));
        app(AuditLogger::class)->log('Deleted client', $name, $r->user());

        return ApiResponse::noContent();
    }

    public function restore(Request $r, string $id): Response
    {
        $s = $this->svc($r);
        $s->restore($s->find($id));

        return ApiResponse::noContent();
    }

    public function convert(Request $r, string $id): Response
    {
        $s = $this->svc($r);
        $s->convert($s->find($id));

        return ApiResponse::noContent();
    }

    public function addNote(Request $r, string $id): JsonResponse
    {
        $s = $this->svc($r);

        return ApiResponse::created($s->addNote($s->find($id), (string) $r->input('body', '')));
    }

    public function removeNote(Request $r, string $id, string $noteId): Response
    {
        $s = $this->svc($r);
        $s->removeNote($s->find($id), $noteId);

        return ApiResponse::noContent();
    }

    public function addDependent(Request $r, string $id): JsonResponse
    {
        $s = $this->svc($r);

        return ApiResponse::created($s->addDependent($s->find($id), $r->all()));
    }

    public function removeDependent(Request $r, string $id, string $dependentId): Response
    {
        $s = $this->svc($r);
        $s->removeDependent($s->find($id), $dependentId);

        return ApiResponse::noContent();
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

    public function bulkTag(Request $r): JsonResponse
    {
        $ids = array_values(array_filter((array) $r->input('ids', []), 'is_scalar'));

        return ApiResponse::success(['updated' => $this->svc($r)->bulkAddTag($ids, (string) $r->input('tag', ''))]);
    }
}
