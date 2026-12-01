<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Auth\ChangePasswordRequest;
use App\Http\Requests\Auth\ForgotPasswordRequest;
use App\Http\Requests\Auth\LoginRequest;
use App\Http\Requests\Auth\ResetPasswordRequest;
use App\Http\Resources\UserResource;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\TwoFactorService;
use App\Support\ApiResponse;
use Illuminate\Auth\Events\PasswordReset;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Session (cookie) authentication for the React app via Laravel Sanctum.
 * The SPA first calls GET /sanctum/csrf-cookie, then sends X-XSRF-TOKEN with every change.
 */
class AuthController extends Controller
{
    public function __construct(private readonly AuditLogger $audit) {}

    /** Session key of a sign-in waiting for its two-step code. */
    private const PENDING = 'two_factor.pending';

    /** Minutes the code step stays open after the password was accepted. */
    private const PENDING_MINUTES = 10;

    /**
     * POST /api/v1/auth/login — email + password. With two-step sign-in on (and this device not trusted), nobody is
     * signed in yet: the answer is 202 {twoFactor: true} and the code goes to POST /auth/two-factor-challenge.
     */
    public function login(LoginRequest $request, TwoFactorService $twoFactor): JsonResponse
    {
        try {
            $user = $request->verifiedUser();
        } catch (ValidationException $e) {
            $this->audit->log('Sign-in failed', Str::lower((string) $request->input('email')));
            throw $e;
        }

        $request->session()->regenerate(); // prevents session fixation

        if ($user->hasTwoFactor() && ! $twoFactor->isTrusted($request, $user)) {
            $request->session()->put(self::PENDING, ['id' => $user->id, 'remember' => $request->boolean('remember'), 'at' => now()->timestamp]);

            return ApiResponse::success(['twoFactor' => true], 202);
        }

        return $this->signIn($request, $user, $request->boolean('remember'), 'Signed in');
    }

    /** POST /api/v1/auth/two-factor-challenge {code | recoveryCode, trustDevice} — the second step of signing in. */
    public function twoFactorChallenge(Request $request, TwoFactorService $twoFactor): JsonResponse
    {
        $pending = $request->session()->get(self::PENDING);
        $fresh = is_array($pending) && (int) ($pending['at'] ?? 0) > now()->subMinutes(self::PENDING_MINUTES)->timestamp;
        $user = $fresh ? User::query()->where('is_active', true)->find($pending['id'] ?? 0) : null;
        if (! $user || ! $user->hasTwoFactor()) {
            $request->session()->forget(self::PENDING);

            return ApiResponse::error('Your sign-in timed out. Enter your email and password again.', 'two_factor_expired', 409);
        }

        // 5 wrong codes → start again from the password (and wait); codes cannot be guessed in a loop.
        $key = 'two-factor|'.$user->id;
        if (RateLimiter::tooManyAttempts($key, 5)) {
            $request->session()->forget(self::PENDING);
            $seconds = RateLimiter::availableIn($key);

            return ApiResponse::error("Too many wrong codes. Wait {$seconds} seconds, then sign in again.", 'two_factor_expired', 429);
        }

        $field = $request->filled('recoveryCode') ? 'recoveryCode' : 'code';
        $how = $twoFactor->check($user, $request->input('code'), $request->input('recoveryCode'));
        if (! $how) {
            RateLimiter::hit($key, 300);
            $this->audit->log('Two-step code failed', $user->email, $user);
            throw ValidationException::withMessages([$field => $field === 'code' ? 'That code is not right. Type the newest 6-digit code from your authenticator app.' : 'That backup code is not right, or it was already used.']);
        }

        RateLimiter::clear($key);
        $request->session()->forget(self::PENDING);
        $response = $this->signIn($request, $user, (bool) ($pending['remember'] ?? false), $how === 'backup' ? 'Signed in with a backup code' : 'Signed in (two-step)');

        return $request->boolean('trustDevice') ? $response->withCookie($twoFactor->trustCookie($user)) : $response;
    }

    private function signIn(Request $request, User $user, bool $remember, string $action): JsonResponse
    {
        Auth::guard('web')->login($user, $remember);
        $request->session()->regenerate();
        $user->forceFill(['last_login_at' => now()])->save();
        $this->audit->log($action, $user->email, $user);

        return ApiResponse::success(new UserResource($user));
    }

    // ---- Two-step sign-in settings (signed in)

    /** GET /api/v1/auth/two-factor */
    public function twoFactorStatus(Request $request, TwoFactorService $twoFactor): JsonResponse
    {
        return ApiResponse::success($twoFactor->status($request->user()));
    }

    /** POST /api/v1/auth/two-factor/setup {password} — a new secret for the authenticator app (QR code). */
    public function twoFactorSetup(Request $request, TwoFactorService $twoFactor): JsonResponse
    {
        return ApiResponse::success($twoFactor->start($request->user(), (string) $request->input('password', '')));
    }

    /** POST /api/v1/auth/two-factor/confirm {code} — turns it on; returns the backup codes (shown once). */
    public function twoFactorConfirm(Request $request, TwoFactorService $twoFactor): JsonResponse
    {
        $out = $twoFactor->confirm($request->user(), (string) $request->input('code', ''));

        // This device is the one just set up: trust it, so the advisor is not asked again right away.
        return ApiResponse::success($out)->withCookie($twoFactor->trustCookie($request->user()->fresh()));
    }

    /** POST /api/v1/auth/two-factor/recovery-codes {password} — new backup codes (the old ones stop working). */
    public function twoFactorRecoveryCodes(Request $request, TwoFactorService $twoFactor): JsonResponse
    {
        return ApiResponse::success($twoFactor->newRecoveryCodes($request->user(), (string) $request->input('password', '')));
    }

    /** POST /api/v1/auth/two-factor/disable {password} */
    public function twoFactorDisable(Request $request, TwoFactorService $twoFactor): Response
    {
        $twoFactor->disable($request->user(), (string) $request->input('password', ''));

        return ApiResponse::noContent()->withCookie(cookie()->forget(TwoFactorService::TRUST_COOKIE));
    }

    /** GET /api/v1/auth/me — the signed-in advisor, or 401. */
    public function me(Request $request): JsonResponse
    {
        return ApiResponse::success(new UserResource($request->user()));
    }

    /** POST /api/v1/auth/logout */
    public function logout(Request $request): Response
    {
        $this->audit->log('Signed out', $request->user()?->email);

        Auth::guard('web')->logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return ApiResponse::noContent();
    }

    /**
     * POST /api/v1/auth/forgot-password — always the same answer, whether or not the email has an account
     * (no account enumeration). If it does, a reset link is emailed.
     */
    public function forgotPassword(ForgotPasswordRequest $request): JsonResponse
    {
        Password::sendResetLink(['email' => Str::lower((string) $request->input('email'))]);

        return ApiResponse::success(['message' => 'If an account exists for that email, a reset link has been sent.'], 202);
    }

    /** POST /api/v1/auth/reset-password — with the token from the emailed link. */
    public function resetPassword(ResetPasswordRequest $request): JsonResponse
    {
        $status = Password::reset(
            [
                'email' => Str::lower((string) $request->input('email')),
                'password' => (string) $request->input('password'),
                'password_confirmation' => (string) $request->input('password_confirmation'),
                'token' => (string) $request->input('token'),
            ],
            function (User $user, string $password) {
                $user->forceFill(['password' => $password, 'remember_token' => Str::random(60)])->save();
                $this->endOtherSessions($user, null);
                event(new PasswordReset($user));
                $this->audit->log('Reset password', $user->email, $user);
            },
        );

        if ($status !== Password::PASSWORD_RESET) {
            throw ValidationException::withMessages(['email' => 'This reset link is invalid or has expired. Request a new one.']);
        }

        return ApiResponse::success(['message' => 'Your password has been reset. You can sign in now.']);
    }

    /** PUT /api/v1/auth/password — change password while signed in; signs out every other device. */
    public function changePassword(ChangePasswordRequest $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $user->forceFill(['password' => (string) $request->input('password'), 'remember_token' => Str::random(60)])->save();

        $request->session()->regenerate();
        $this->endOtherSessions($user, $request->session()->getId());
        $this->audit->log('Changed password', $user->email, $user);

        return ApiResponse::success(['message' => 'Password changed. Other devices have been signed out.']);
    }

    /** Ends the user's other sessions (database session driver). Only that user's session rows are touched. */
    private function endOtherSessions(User $user, ?string $keepSessionId): void
    {
        if (config('session.driver') !== 'database') {
            return;
        }

        DB::table(config('session.table', 'sessions'))
            ->where('user_id', $user->getKey())
            ->when($keepSessionId, fn ($q) => $q->where('id', '!=', $keepSessionId))
            ->delete();
    }
}
