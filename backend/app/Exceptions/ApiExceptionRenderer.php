<?php

namespace App\Exceptions;

use App\Support\ApiResponse;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Session\TokenMismatchException;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\HttpKernel\Exception\MethodNotAllowedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Throwable;

/**
 * Turns every exception on /api/* into the standard error envelope. Internal details (SQL, stack traces,
 * file paths) never reach the client unless APP_DEBUG=true on a development machine.
 */
final class ApiExceptionRenderer
{
    public static function render(Throwable $e, Request $request): ?JsonResponse
    {
        if (! $request->is('api/*')) {
            return null;
        }

        return match (true) {
            $e instanceof ValidationException => ApiResponse::error('The given data was invalid.', 'validation_failed', 422, $e->errors()),
            $e instanceof BusinessRuleException => ApiResponse::error($e->getMessage(), $e->errorCode, $e->status, null, $e->rule, $e->data),
            $e instanceof AuthenticationException => ApiResponse::error('You are not signed in.', 'unauthenticated', 401),
            $e instanceof AuthorizationException, $e instanceof AccessDeniedHttpException => ApiResponse::error('You do not have permission to do this.', 'forbidden', 403),
            $e instanceof ModelNotFoundException, $e instanceof NotFoundHttpException => ApiResponse::error('The requested resource was not found.', 'not_found', 404),
            $e instanceof MethodNotAllowedHttpException => ApiResponse::error('This method is not allowed for this endpoint.', 'method_not_allowed', 405),
            $e instanceof TokenMismatchException => ApiResponse::error('Your session expired. Please try again.', 'csrf_token_mismatch', 419),
            $e instanceof ThrottleRequestsException => ApiResponse::error(
                'Too many requests. Please wait a moment and try again.',
                'too_many_requests',
                429,
                headers: array_intersect_key($e->getHeaders(), array_flip(['Retry-After', 'X-RateLimit-Limit', 'X-RateLimit-Remaining'])),
            ),
            $e instanceof HttpExceptionInterface => self::http($e),
            default => self::serverError($e),
        };
    }

    private static function http(HttpExceptionInterface $e): JsonResponse
    {
        $status = $e->getStatusCode();
        $message = $status === 419 ? 'Your session expired. Please try again.' : ($e->getMessage() ?: 'The request could not be completed.');
        $code = $status === 419 ? 'csrf_token_mismatch' : ($status === 503 ? 'service_unavailable' : 'http_error');

        return ApiResponse::error($message, $code, $status, headers: $e->getHeaders());
    }

    private static function serverError(Throwable $e): JsonResponse
    {
        $data = config('app.debug') ? ['exception' => $e::class, 'detail' => $e->getMessage()] : null;

        return ApiResponse::error('Something went wrong on our side. Please try again.', 'server_error', 500, data: $data);
    }
}
