# 7. Security Design

Threat model (summary): a single high-value account holding personal and financial data of third parties. Primary risks: credential theft/brute force, XSS, CSRF, injection (including NoSQL operator injection), insecure uploads, data exposure through logs/backups, accidental unapproved email, and future cross-tenant leakage.

## 7.1 Authentication
| Control | Design |
|---|---|
| Mechanism | Laravel Sanctum **SPA cookie authentication** (session cookie `HttpOnly; Secure; SameSite=Lax`, `__Host-` prefix where possible). No tokens in JS-accessible storage. |
| CSRF | `/sanctum/csrf-cookie` then `X-XSRF-TOKEN` header on state-changing calls. |
| Password hashing | Argon2id (Laravel `argon2id`; bcrypt cost ≥ 12 as fallback); rehash on login if parameters change. |
| Password policy | ≥ 12 characters, checked against a common-password list (Laravel `Password::min(12)->uncompromised()`), no composition rules that encourage weak patterns. |
| Brute-force | 5 failed attempts per email+IP → throttle 15 min; progressive `locked_until`; generic error message; failures audited; no account enumeration on login/forgot-password. |
| MFA | Optional TOTP (RFC 6238); secret encrypted at rest (`Crypt`/app key); 10 one-time recovery codes stored hashed; re-auth required to disable. |
| Session | Idle timeout 8 h (30 days with "keep me signed in" on a trusted device); absolute max 30 days; session regenerated on login; all other sessions revoked on password change; session store in Redis (prod). Concurrent session list and revoke. |
| Password reset | Signed, single-use token, 60-minute expiry, throttled; email sent only to the account address. |
| Logout | Server-side invalidation; `Clear-Site-Data` optional. |

## 7.2 Authorization
- **Tenant isolation:** `BelongsToAdvisor` global scope on every model + explicit `advisor_id` in all queries (including aggregation pipelines and jobs). Unit tests assert that a second advisor cannot read, update or enumerate another's data (AC-NFR-01).
- **Policies:** one Laravel Policy per model; sensitive abilities are explicit (`markLapsed`, `approveEmail`, `hardDelete`, `rollbackImport`).
- **Route model binding** resolves through the scoped query, so foreign IDs return 404.
- **Roles (future):** `advisor`, `assistant` (no hard delete/export), `admin`; the `role` column exists from day one; v1 enforces `advisor` only.
- **Re-authentication (step-up):** password (and TOTP if enabled) required for: hard delete, full data export, disabling 2FA, enabling email auto-send, changing email address.

## 7.3 API protection
| Layer | Control |
|---|---|
| Transport | HTTPS only (TLS 1.2+), HSTS (1 year, preload-ready), HTTP→HTTPS redirect |
| Rate limiting | Per-route named limiters (see API spec §5.1); stricter on auth, email approval, import |
| CORS | Same-origin by design; if split domains are ever used, allow only the exact app origin with credentials, no wildcards |
| Headers | `Content-Security-Policy` (default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' fonts.googleapis.com; font-src fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` minimal, `X-Frame-Options: DENY`, `Cache-Control: no-store` on authenticated API responses |
| Error handling | Generic messages; stack traces only in logs; `request_id` returned for support |
| Mass assignment | Explicit `$fillable`; FormRequests return only validated fields (`validated()`) |
| Idempotency | `Idempotency-Key` for approve/commit; unique `email_logs.idempotency_key` |
| Webhooks (email provider) | Verified signature, dedicated route, IP allowlist if provider supports it |
| Dependency hygiene | `composer audit` and `npm audit` in CI; pinned versions; Dependabot |

## 7.4 Input validation and injection defence
- Layered validation (frontend Zod → FormRequest → Mongo `$jsonSchema`).
- **NoSQL injection:** never pass raw request arrays/objects into queries; cast query params to scalars/enums; reject keys beginning with `$` or containing `.` in any user-supplied object (middleware `RejectOperatorKeys`); sort/filter field names validated against allowlists; regex search input escaped (`preg_quote`) and length-limited.
- **XSS:** React escapes by default; no `dangerouslySetInnerHTML` except sanitized email-template preview (server-side allowlist sanitizer, e.g. HTMLPurifier; client DOMPurify as second layer, rendered in a sandboxed iframe).
- **Email header injection:** subject/recipient values stripped of CR/LF; recipient taken from the stored client record, never from free request input.
- **SSRF/links:** `links[].url` must be `https`; no server-side fetching of user URLs.
- **CSV/Excel formula injection:** exports prefix cells beginning with `= + - @` with `'`; imports treat cells as text.
- **Output:** API Resources return an explicit field list; password/secret fields are `$hidden`.

## 7.5 File upload restrictions (Excel/CSV import only)
| Control | Rule |
|---|---|
| Allowed types | `.xlsx`, `.csv` — verified by extension **and** MIME sniffing **and** magic bytes (ZIP signature for xlsx); `.xls`, `.xlsm`/macros, `.ods` rejected |
| Size/rows | ≤ 10 MB; ≤ 5,000 rows; ≤ 50 columns; xlsx decompressed size cap (zip-bomb protection, ≤ 50 MB) |
| Storage | Randomized filename on a **non-public** disk (`storage/app/imports`); never served directly; deleted 24 h after commit/failure; checksum recorded |
| Parsing | Library in read-only mode with formulas, external links and macros ignored (`openspout` streaming reader); parsing runs in a queue worker with memory/time limits |
| Malware | Optional ClamAV scan hook before parsing (recommended for production) |
| Authorization | Only the owning advisor can access the job; rate limit 5 uploads/hour |
| Profile photo (if added) | Image-only (jpeg/png/webp), ≤ 2 MB, re-encoded server-side, EXIF stripped |

## 7.6 Sensitive data handling
| Data | Classification | Handling |
|---|---|---|
| Passwords, 2FA secrets, recovery codes | Secret | Hashed / encrypted; never logged or returned |
| Birth date, phone, email, address | Personal | Encrypted in transit and at rest (Atlas encryption at rest); masked in logs |
| Income band, beneficiaries, policy details, notes | Sensitive personal/financial | Field-level encryption (Laravel `encrypted` cast, or MongoDB Client-Side Field Level Encryption — decision: start with application-level encrypted casts for `income_band` and `notes`; keep searchable fields unencrypted); excluded from exports unless requested |
| Email bodies | Personal | Redacted after retention period; never logged |
| Secrets (DB URI, mail keys, APP_KEY) | Secret | `.env` only; file mode 600; separate values per environment; rotated on suspected exposure; never committed |
| Logs | | Masking helper for emails/phones; no request bodies; no policy numbers beyond last 4 |
| Non-prod | | **Synthetic data only**; production data never copied to dev (NFR-PRV-08) |
| Privacy requests | | Client export + hard delete endpoints (audited; delete leaves an audit stub only) |
| Data minimization | | Optional sensitive fields; no storage of government IDs, bank/card numbers, or medical details in v1 |

## 7.7 Auditing and monitoring
- `audit_logs` append-only (DB role without update/delete), includes login success/fail, status changes (especially Lapsed), approvals/sends, exports, imports/rollbacks, settings and permission-sensitive actions.
- Alerts (in-app/Sentry): repeated failed logins, new-device login, 2FA disabled, large export, auto-send enabled.
- Log retention 90 days (app), audit ≥ 2 years.

## 7.8 Backup and recovery strategy
| Item | Design |
|---|---|
| Database | Atlas continuous/cloud backup with point-in-time recovery if tier allows; otherwise daily snapshot + `mongodump` (gzip, encrypted with `age`/GPG) to off-site object storage (separate provider/account) |
| Retention | Daily × 30 days, weekly × 12 weeks, monthly × 12 months |
| Config & code | Git repo (private); `.env` copy in a password manager; infrastructure notes in runbook |
| Uploaded files | Ephemeral by design (not backed up) |
| RPO / RTO | RPO ≤ 24 h (≤ 1 h with PITR); RTO ≤ 4 h |
| Restore testing | Before go-live and quarterly: restore into a scratch Atlas cluster, run `db:verify-counts`, document the result |
| Monitoring | AUT-12 checks last successful backup < 26 h; failure → notification |
| User-level safety nets | Soft delete (30 days), import rollback (14 days), full self-service export |
| Disaster scenarios | VPS loss → rebuild from runbook + restore DB; Atlas outage → wait/failover per Atlas SLA; compromised account → revoke sessions, rotate `APP_KEY`/secrets, restore from clean backup, review audit log |

## 7.9 Secure development lifecycle
Code review checklist (injection, tenant scope, authorization, logging); tests for each BR-SAFE rule and tenant isolation; CI static analysis (PHPStan/Larastan level 6+, ESLint, TypeScript strict); secrets scanning (gitleaks); pre-release security review (OWASP ASVS L2 mapping for authentication, session, access control, validation, cryptography, logging).

## 7.10 Residual risks and open decisions
| # | Item | Status |
|---|---|---|
| S1 | Field-level encryption approach (Laravel encrypted casts vs Mongo CSFLE) | Decide in Phase 4 spike; default = Laravel casts |
| S2 | Windows Application Control may block the PHP `mongodb` DLL on the dev machine | Spike 1 (before Phase 4 coding of the API) |
| S3 | Compliance clearance with agency (Q3) | Open; required before real client data |
| S4 | Antivirus scanning for uploads | Recommended; optional for v1 |
| S5 | Email provider selection and domain authentication (SPF/DKIM/DMARC) | Open (Q6) |
