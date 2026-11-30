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
use App\Support\ApiResponse;
use Illuminate\Auth\Events\PasswordReset;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Session (cookie) authentication for the React app via Laravel Sanctum.
 * The SPA first calls GET /sanctum/csrf-cookie, then sends X-XSRF-TOKEN with every change.
 */
class AuthController extends Controller
{
    public function __construct(private readonly AuditLogger $audit) {}

    /** POST /api/v1/auth/login */
    public function login(LoginRequest $request): JsonResponse
    {
        try {
            $request->authenticate();
        } catch (ValidationException $e) {
            $this->audit->log('Sign-in failed', Str::lower((string) $request->input('email')));
            throw $e;
        }

        $request->session()->regenerate(); // prevents session fixation

        /** @var User $user */
        $user = $request->user();
        $user->forceFill(['last_login_at' => now()])->save();
        $this->audit->log('Signed in', $user->email, $user);

        return ApiResponse::success(new UserResource($user));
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
