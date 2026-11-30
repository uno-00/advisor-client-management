<?php

namespace App\Support;

/**
 * Upload rules (port of the React app's lib/files.ts): PDF/JPG/PNG/DOCX, ≤ 5 MB, no dangerous double extensions,
 * declared type must match the extension. Returns an error message, or null when the file is acceptable.
 */
final class Uploads
{
    public const MAX_BYTES = 5 * 1024 * 1024;

    private const MIME_BY_EXT = [
        'pdf' => ['application/pdf'],
        'jpg' => ['image/jpeg'],
        'jpeg' => ['image/jpeg'],
        'png' => ['image/png'],
        'docx' => ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ];

    private const DANGEROUS = ['exe', 'js', 'bat', 'cmd', 'sh', 'ps1', 'vbs', 'msi', 'com', 'scr', 'php', 'html', 'htm', 'svg', 'jar', 'dll'];

    public static function check(string $name, int $size, ?string $type): ?string
    {
        $parts = explode('.', strtolower($name));
        if (count($parts) < 2 || $parts[0] === '') {
            return 'The file needs a name and an extension (PDF, JPG, PNG or DOCX).';
        }
        $ext = end($parts);
        if (! array_key_exists($ext, self::MIME_BY_EXT)) {
            return "\".{$ext}\" files aren't allowed. Use PDF, JPG, PNG or DOCX.";
        }
        foreach (array_slice($parts, 1, -1) as $p) {
            if (in_array($p, self::DANGEROUS, true)) {
                return 'This file name looks unsafe. Rename it and try again.';
            }
        }
        if ($type && ! in_array($type, self::MIME_BY_EXT[$ext], true)) {
            return 'The file content type does not match its extension.';
        }
        if ($size <= 0) {
            return 'The file is empty.';
        }
        if ($size > self::MAX_BYTES) {
            return 'The file is too large (max 5 MB).';
        }

        return null;
    }
}
