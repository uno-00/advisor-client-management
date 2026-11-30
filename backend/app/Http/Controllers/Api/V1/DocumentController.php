<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Document;
use App\Support\ApiResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\Response;

/** GET /api/v1/documents/{id}/file — opens a stored file; only for the advisor who owns it (others get 404). */
class DocumentController extends Controller
{
    public function file(Request $r, string $id): Response
    {
        $doc = Document::query()->where('user_id', $r->user()->id)->findOrFail($id);
        if (! $doc->stored_path || ! Storage::disk('local')->exists($doc->stored_path)) {
            return ApiResponse::error('Only the file’s details were saved (it was added before files were stored). Upload it again to keep a copy.', 'not_found', 404);
        }
        // PDFs and pictures open in the browser; Word files download.
        $inline = in_array($doc->mime_type, ['application/pdf', 'image/jpeg', 'image/png'], true);

        return Storage::disk('local')->response($doc->stored_path, $doc->original_name, [
            'Content-Type' => $doc->mime_type,
        ], $inline ? 'inline' : 'attachment');
    }
}
