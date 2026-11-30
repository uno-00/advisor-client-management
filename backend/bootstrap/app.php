<?php

use App\Exceptions\ApiExceptionRenderer;
use App\Http\Middleware\EnsureUserIsActive;
use App\Http\Middleware\ForceJsonResponse;
use App\Http\Middleware\SecurityHeaders;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        apiPrefix: 'api/v1',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        // Sanctum SPA authentication: requests from the React app (SANCTUM_STATEFUL_DOMAINS) use the
        // session cookie + CSRF token instead of API tokens.
        $middleware->statefulApi();

        $middleware->api(prepend: [ForceJsonResponse::class], append: [SecurityHeaders::class]);
        $middleware->throttleApi('api');

        $middleware->alias(['active' => EnsureUserIsActive::class]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );

        // Every API error uses the standard envelope { message, code, errors?, rule?, data? }.
        $exceptions->render(fn (Throwable $e, Request $request) => ApiExceptionRenderer::render($e, $request));

        // A business-rule refusal (duplicate client, send before approval…) is an expected answer like a
        // validation error, not a fault: keep it out of laravel.log so real errors stay visible.
        $exceptions->dontReport(\App\Exceptions\BusinessRuleException::class);

        // Never write passwords or tokens to the logs.
        $exceptions->dontFlash(['current_password', 'password', 'password_confirmation', 'token']);
    })->create();
