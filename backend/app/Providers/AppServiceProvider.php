<?php

namespace App\Providers;

use App\Models\AfterSale;
use App\Models\Appointment;
use App\Models\Backup;
use App\Models\Client;
use App\Models\ClientUpdate;
use App\Models\Document;
use App\Models\EmailMessage;
use App\Models\EmailTemplate;
use App\Models\ImportJob;
use App\Models\NewBusinessCase;
use App\Models\Opportunity;
use App\Models\Policy;
use App\Models\Task;
use App\Models\User;
use App\Policies\OwnedModelPolicy;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /** Records with a `user_id`: an advisor can only reach their own (OwnedModelPolicy). */
    private const OWNED_MODELS = [
        Client::class, Policy::class, Task::class, Appointment::class, Opportunity::class, NewBusinessCase::class,
        AfterSale::class, EmailTemplate::class, EmailMessage::class, ClientUpdate::class, Document::class,
        ImportJob::class, Backup::class,
    ];

    public function register(): void
    {
        //
    }

    public function boot(): void
    {
        // Catch mistakes early in development: lazy-loading in loops, silently dropped attributes.
        Model::shouldBeStrict(! $this->app->isProduction());

        // Online (production) every link the app builds is https://.
        if ($this->app->isProduction()) {
            URL::forceScheme('https');
        }

        foreach (self::OWNED_MODELS as $model) {
            Gate::policy($model, OwnedModelPolicy::class);
        }

        // General API limit per signed-in advisor (or per IP when signed out).
        RateLimiter::for('api', fn (Request $request) => Limit::perMinute(120)->by($request->user()?->getKey() ?: $request->ip()));
        // Sign-in: per IP on top of the per-email lockout in LoginRequest.
        RateLimiter::for('login', fn (Request $request) => Limit::perMinute(10)->by($request->ip()));
        // Password recovery emails.
        RateLimiter::for('password-reset', fn (Request $request) => Limit::perMinute(5)->by($request->ip()));

        // Password-reset emails link to the React app, which posts the token to /api/v1/auth/reset-password.
        ResetPassword::createUrlUsing(function (User $user, string $token) {
            return config('advisordesk.frontend_url').'/reset-password?'.http_build_query(['token' => $token, 'email' => $user->email]);
        });
    }
}
