<?php

/*
| Cross-Origin Resource Sharing for the React app.
| Only the origins in CORS_ALLOWED_ORIGINS (default: FRONTEND_URL) may call the API, and they may send
| cookies (needed for Sanctum's session sign-in). Never use "*" together with credentials.
|
| In development the Vite dev server proxies /api and /sanctum to Laravel, so the browser sees a single
| origin and CORS is not even needed; this config covers direct cross-origin calls.
*/

$origins = array_values(array_filter(array_map(
    fn (string $o) => rtrim(trim($o), '/'),
    explode(',', (string) env('CORS_ALLOWED_ORIGINS', env('FRONTEND_URL', 'http://localhost:5173'))),
)));

return [

    'paths' => ['api/*', 'sanctum/csrf-cookie'],

    'allowed_methods' => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],

    'allowed_origins' => $origins,

    'allowed_origins_patterns' => [],

    'allowed_headers' => ['Accept', 'Content-Type', 'X-Requested-With', 'X-XSRF-TOKEN', 'Idempotency-Key'],

    'exposed_headers' => ['Retry-After'],

    'max_age' => 600,

    'supports_credentials' => true,

];
