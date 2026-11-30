# AdvisorDesk API — Phase 1 setup & API foundation

Backend: **Laravel 13.44** (PHP 8.4) in `backend/` · Database: **MySQL** (XAMPP's MariaDB 10.11 tested) · Auth: **Laravel Sanctum** (session cookie for the React app).

## 1. Requirements
- PHP 8.3+ with `pdo_mysql`, `openssl`, `mbstring`, `fileinfo` (already on this machine: PHP 8.4.22).
- Composer 2 (only needed to add/upgrade packages; `vendor/` is already installed). Install from https://getcomposer.org/download/.
- XAMPP with **MySQL started** (XAMPP Control Panel → MySQL → Start).

## 2. First-time setup (already done on this machine)
```bash
cd backend
cp .env.example .env            # then set DB_USERNAME / DB_PASSWORD
php artisan key:generate        # BACK UP the APP_KEY: it decrypts encrypted client fields
# create the database once (or in phpMyAdmin): CREATE DATABASE financial_advisor_crm CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
php artisan migrate             # creates the tables (safe: never drops anything)
php artisan advisor:create      # creates YOUR sign-in account; the password is asked at a hidden prompt
```

## 3. Daily use (development)
```bash
# terminal 1 — API on http://127.0.0.1:8000
cd backend && php artisan serve
# terminal 2 — React app on http://localhost:5173 (proxies /api and /sanctum to the API)
npm run dev
```
The React app still runs on mock data (`VITE_API_MODE=mock`, the default). Phase 2 connects each module to the API; then you set `VITE_API_MODE=live`.

## 4. Checks
```bash
cd backend
php artisan test                 # 37 tests, temporary in-memory database — never touches MySQL
php artisan migrate:status       # every migration "Ran"
curl http://127.0.0.1:8000/api/v1/health
```

## 5. API conventions (`/api/v1`)
- **Success:** `{ "data": … , "meta"?: … }`
- **Failure:** `{ "message", "code", "errors"?: { field: [messages] }, "rule"?: "BR-…", "data"? }`
  - `validation_failed` 422 · `unauthenticated` 401 · `forbidden` 403 · `account_disabled` 403 · `not_found` 404 · `method_not_allowed` 405 · `rule_violation` 409 (+ `rule`) · `csrf_token_mismatch` 419 · `too_many_requests` 429 (+ `Retry-After`) · `server_error` 500 (no internal details unless `APP_DEBUG=true`).
  - This is exactly the shape `src/services/http/errors.ts` (ApiError) parses.
- **Sign-in flow (Sanctum SPA):** `GET /sanctum/csrf-cookie` → `POST /api/v1/auth/login` with header `X-XSRF-TOKEN` → session cookie. Every change (POST/PUT/PATCH/DELETE) sends `X-XSRF-TOKEN`; the frontend's http client already does this.

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/api/v1/health` | public | API + database status (200 ok / 503 degraded); no connection details |
| GET | `/sanctum/csrf-cookie` | public | CSRF cookie for the SPA |
| POST | `/api/v1/auth/login` | public, rate-limited | `{ email, password, remember? }` → the advisor |
| POST | `/api/v1/auth/forgot-password` | public, rate-limited | always 202 (no account enumeration); emails a link to `FRONTEND_URL/reset-password` |
| POST | `/api/v1/auth/reset-password` | public, rate-limited | `{ token, email, password, password_confirmation }` |
| GET | `/api/v1/auth/me` | signed in | the advisor `{ id, name, email, role, agentCode, … }` |
| POST | `/api/v1/auth/logout` | signed in | ends the session (204) |
| PUT | `/api/v1/auth/password` | signed in | `{ current_password, password, password_confirmation }`; signs out other devices |

## 6. Security in place
- Passwords: bcrypt (12 rounds); policy ≥ 10 characters with letters and numbers; no public sign-up.
- Sign-in: same message for wrong password / unknown email / deactivated account; 5 failures per email+IP → 1-minute lock; plus 10/min per IP. Session ID regenerated at sign-in (no fixation).
- Sessions: stored in the database, **encrypted**, `HttpOnly`, `SameSite=Lax` (set `SESSION_SECURE_COOKIE=true` with HTTPS).
- CSRF on every state change; CORS limited to `CORS_ALLOWED_ORIGINS` with credentials (never `*`).
- Authorization: every private route needs a signed-in **active** advisor; `OwnedModelPolicy` + `ownedBy()` scope limit every record to its owner; `user_id` is never mass-assignable.
- Sensitive data: `clients.income_band` and `client_notes.body` encrypted at rest; document/backup storage paths hidden from API output.
- Headers: `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`; HSTS on HTTPS.
- Logs: passwords/tokens never flashed or logged; security events in `audit_logs` (sign-in, failed sign-in, sign-out, password changes).
- Rate limit: 120 requests/min per advisor on the API.

## 7. Not in Phase 1 (by design)
Module endpoints (clients, policies, payments, …), real email sending, file uploads to storage, scheduled reminders, Excel import, and connecting the React app (`live` adapters) — Phase 2+.
