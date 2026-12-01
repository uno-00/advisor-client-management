<?php

use Illuminate\Support\Facades\Route;

/*
| The React app, served by Laravel from the same address as the API (production / Hostinger).
| `scripts/build-deploy.mjs` copies the built app into public/ (its index.html as public/spa.html).
| Every page address (/dashboard, /clients/12, /settings/security …) returns that page; the app then shows the
| right screen. API, Sanctum and health routes are not caught here.
| In development the app runs on Vite (npm run dev) instead, and this falls back to a short notice.
*/
Route::get('/{path?}', function () {
    $spa = public_path('spa.html');
    if (! is_file($spa)) {
        return response('AdvisorDesk API is running. Open the app with "npm run dev" (development) or deploy the built app (see docs/deploy).', 200)
            ->header('Content-Type', 'text/plain; charset=UTF-8');
    }

    return response()->file($spa, [
        'Content-Type' => 'text/html; charset=UTF-8',
        // Always fetch the newest page after an update; the hashed JS/CSS files are cached by the browser.
        'Cache-Control' => 'no-cache, private',
        'X-Content-Type-Options' => 'nosniff',
        'X-Frame-Options' => 'DENY',
        // same-origin: the app's own API calls carry the Referer Sanctum needs; other sites get none.
        'Referrer-Policy' => 'same-origin',
    ]);
})->where('path', '^(?!api/|api$|sanctum/|up$|storage/).*$');
