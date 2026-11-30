<?php

namespace App\Support;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Response;

/**
 * The single JSON shape for every /api/v1 response.
 *
 *   success:  { "data": …, "meta"?: {…} }
 *   failure:  { "message": "…", "code": "…", "errors"?: {field: [messages]}, "rule"?: "BR-…", "data"?: … }
 *
 * The failure shape is exactly what the React app's http client (src/services/http) parses into ApiError.
 */
final class ApiResponse
{
    public static function success(mixed $data = null, int $status = 200, ?array $meta = null): JsonResponse
    {
        $body = ['data' => $data];
        if ($meta !== null) {
            $body['meta'] = $meta;
        }

        return response()->json($body, $status);
    }

    public static function created(mixed $data = null): JsonResponse
    {
        return self::success($data, 201);
    }

    public static function noContent(): Response
    {
        return response()->noContent();
    }

    /**
     * @param  array<string, array<int, string>>|null  $errors
     */
    public static function error(string $message, string $code, int $status, ?array $errors = null, ?string $rule = null, mixed $data = null, array $headers = []): JsonResponse
    {
        $body = ['message' => $message, 'code' => $code];
        if ($errors) {
            $body['errors'] = $errors;
        }
        if ($rule) {
            $body['rule'] = $rule;
        }
        if ($data !== null) {
            $body['data'] = $data;
        }

        return response()->json($body, $status, $headers);
    }
}
