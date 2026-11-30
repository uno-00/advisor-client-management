<?php

namespace App\Support;

use App\Models\Document;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * The bytes of uploaded files (client and policy documents, payment receipts, signed delivery forms).
 * The app sends a file as a data URL next to its details; it is checked to really be a PDF / JPG / PNG / DOCX
 * (magic numbers, not just the name) and saved on the private disk (storage/app/private/documents/<advisor>/),
 * which is never served directly — only through GET /api/v1/documents/{id}/file for the advisor who owns it.
 */
final class StoredFiles
{
    private const MAGIC = [
        'pdf' => ['%PDF-'],
        'jpg' => ["\xFF\xD8\xFF"],
        'jpeg' => ["\xFF\xD8\xFF"],
        'png' => ["\x89PNG\r\n\x1A\n"],
        'docx' => ["PK\x03\x04"],
    ];

    /** The file's bytes from "data:<type>;base64,…", or null when no content was sent (details only). */
    public static function decode(mixed $content, string $name, string $field = 'file'): ?string
    {
        if ($content === null || $content === '') {
            return null;
        }
        if (! is_string($content) || ! preg_match('#^data:[^;,]*;base64,(.*)$#s', $content, $m) || ($bytes = base64_decode($m[1], true)) === false) {
            Errors::fail($field, 'The file could not be read. Choose it again.');
        }
        if ($bytes === '') {
            Errors::fail($field, 'The file is empty.');
        }
        if (strlen($bytes) > Uploads::MAX_BYTES) {
            Errors::fail($field, 'The file is too large (max 5 MB).');
        }
        $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
        foreach (self::MAGIC[$ext] ?? [] as $signature) {
            if (str_starts_with($bytes, $signature)) {
                return $bytes;
            }
        }
        Errors::fail($field, "This file isn't a real .{$ext} file. Save it again as PDF, JPG, PNG or DOCX.");
    }

    /** Saves the bytes privately and records where (and the real size) on the document, before it is saved. */
    public static function put(Document $doc, string $bytes, string $name): void
    {
        $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
        $path = 'documents/'.$doc->user_id.'/'.Str::uuid().'.'.$ext;
        Storage::disk('local')->put($path, $bytes);
        $doc->stored_path = $path;
        $doc->size_bytes = strlen($bytes);
    }

    /** Download link of a document whose file is stored, else null (files added before file storage existed). */
    public static function url(?Document $doc): ?string
    {
        return $doc && $doc->stored_path ? "/api/v1/documents/{$doc->id}/file" : null;
    }
}
