<?php

use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\ClientController;
use App\Http\Controllers\Api\V1\DashboardController;
use App\Http\Controllers\Api\V1\DocumentController;
use App\Http\Controllers\Api\V1\EngagementController;
use App\Http\Controllers\Api\V1\HealthController;
use App\Http\Controllers\Api\V1\PolicyController;
use App\Http\Controllers\Api\V1\TaskController;
use App\Http\Controllers\Api\V1\WorkspaceController;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| AdvisorDesk API — version 1 (prefix: /api/v1, see bootstrap/app.php)
|--------------------------------------------------------------------------
| Public:   health, sign-in (password, then the two-step code when it is on).
| Private:  everything else — requires a signed-in, active advisor (auth:sanctum + active).
| Module endpoints (clients, policies, payments, …) are added in Phase 2 inside the private group.
*/

Route::get('/health', HealthController::class)->name('api.health');

Route::prefix('auth')->name('api.auth.')->group(function () {
    Route::post('/login', [AuthController::class, 'login'])->middleware('throttle:login')->name('login');
    Route::post('/two-factor-challenge', [AuthController::class, 'twoFactorChallenge'])->middleware('throttle:login')->name('two-factor-challenge');
});

Route::middleware(['auth:sanctum', 'active'])->group(function () {
    Route::prefix('auth')->name('api.auth.')->group(function () {
        Route::get('/me', [AuthController::class, 'me'])->name('me');
        Route::post('/logout', [AuthController::class, 'logout'])->name('logout');
        Route::put('/password', [AuthController::class, 'changePassword'])->name('password');
        Route::get('/two-factor', [AuthController::class, 'twoFactorStatus'])->name('two-factor');
        Route::middleware('throttle:10,1')->group(function () {
            Route::post('/two-factor/setup', [AuthController::class, 'twoFactorSetup'])->name('two-factor.setup');
            Route::post('/two-factor/confirm', [AuthController::class, 'twoFactorConfirm'])->name('two-factor.confirm');
            Route::post('/two-factor/recovery-codes', [AuthController::class, 'twoFactorRecoveryCodes'])->name('two-factor.recovery-codes');
            Route::post('/two-factor/disable', [AuthController::class, 'twoFactorDisable'])->name('two-factor.disable');
        });
    });

    // Dashboard, sidebar status, global search, notifications
    Route::controller(DashboardController::class)->group(function () {
        Route::get('/dashboard/summary', 'summary');
        Route::get('/dashboard/panels', 'panels');
        Route::get('/dashboard/charts', 'charts');
        Route::get('/system/status', 'status');
        Route::get('/search', 'search');
        Route::get('/calendar', 'calendar');
        Route::get('/notifications', 'notifications');
        Route::post('/notifications/read-all', 'markAllRead');
        Route::post('/notifications/{id}/read', 'markRead')->whereUuid('id');
        Route::delete('/notifications/{id}', 'dismiss')->whereUuid('id');
    });

    // Stored files (documents, receipts, signed delivery forms) — only the owner can open them
    Route::get('/documents/{id}/file', [DocumentController::class, 'file'])->whereNumber('id');

    // Clients & prospects
    Route::prefix('clients')->controller(ClientController::class)->group(function () {
        Route::get('/', 'index');
        Route::get('/all', 'all');
        Route::get('/tags', 'tags');
        Route::post('/', 'store');
        Route::post('/quick', 'quick');
        Route::post('/bulk-tag', 'bulkTag');
        Route::get('/{id}', 'show')->whereNumber('id');
        Route::put('/{id}', 'update')->whereNumber('id');
        Route::post('/{id}/archive', 'archive')->whereNumber('id');
        Route::post('/{id}/restore', 'restore')->whereNumber('id');
        Route::delete('/{id}', 'destroy')->whereNumber('id');
        Route::post('/{id}/convert', 'convert')->whereNumber('id');
        Route::post('/{id}/notes', 'addNote')->whereNumber('id');
        Route::delete('/{id}/notes/{noteId}', 'removeNote')->whereNumber(['id', 'noteId']);
        Route::post('/{id}/dependents', 'addDependent')->whereNumber('id');
        Route::delete('/{id}/dependents/{dependentId}', 'removeDependent')->whereNumber(['id', 'dependentId']);
        Route::post('/{id}/documents', 'addDocument')->whereNumber('id');
        Route::delete('/{id}/documents/{documentId}', 'removeDocument')->whereNumber(['id', 'documentId']);
    });

    // Tasks & appointments
    Route::prefix('tasks')->controller(TaskController::class)->group(function () {
        Route::get('/', 'index');
        Route::post('/', 'store');
        Route::post('/{id}/complete', 'complete')->whereNumber('id');
        Route::post('/{id}/reopen', 'reopen')->whereNumber('id');
        Route::post('/{id}/reschedule', 'reschedule')->whereNumber('id');
        Route::delete('/{id}', 'destroy')->whereNumber('id');
    });
    Route::get('/appointments', [TaskController::class, 'appointments']);
    Route::post('/appointments', [TaskController::class, 'storeAppointment']);
    Route::post('/appointments/{id}/complete', [TaskController::class, 'completeAppointment'])->whereNumber('id');
    Route::post('/appointments/{id}/reopen', [TaskController::class, 'reopenAppointment'])->whereNumber('id');
    Route::delete('/appointments/{id}', [TaskController::class, 'destroyAppointment'])->whereNumber('id');

    // Email Center (nothing is sent without approval), Greetings, Anticipated Lapses (flag-only)
    Route::controller(EngagementController::class)->group(function () {
        Route::post('/email/replies/check', 'checkReplies')->middleware('throttle:20,1');
        Route::post('/email/replies/{id}/reply', 'answerReply')->whereNumber('id');
        Route::get('/email/replies/{id}/attachments/{index}', 'replyAttachment')->whereNumber(['id', 'index'])->middleware('throttle:30,1');
        Route::post('/email/replies/{id}/attachments/{index}/save', 'saveReplyAttachment')->whereNumber(['id', 'index'])->middleware('throttle:30,1');
        Route::get('/clients/{id}/conversations', 'conversations')->whereNumber('id');
        Route::get('/messages', 'messages');
        Route::get('/messages/thread', 'messageThread');
        Route::post('/messages/thread/read', 'readMessageThread');
        Route::post('/clients/{id}/conversations/read', 'readConversations')->whereNumber('id');
        Route::get('/email/drafts', 'drafts');
        Route::post('/email/drafts', 'compose');
        Route::put('/email/drafts/{id}', 'updateDraft')->whereNumber('id');
        Route::post('/email/drafts/{id}/approve', 'approve')->whereNumber('id');
        Route::post('/email/drafts/{id}/reject', 'reject')->whereNumber('id');
        Route::post('/email/drafts/{id}/cancel', 'cancel')->whereNumber('id');
        Route::post('/email/drafts/{id}/send', 'send')->whereNumber('id');
        Route::post('/email/reminders/{installmentId}', 'reminderDraft')->whereNumber('installmentId');
        Route::get('/email/templates', 'templates');
        Route::post('/email/templates', 'saveTemplate');
        Route::delete('/email/templates/{id}', 'removeTemplate')->whereNumber('id');

        Route::get('/celebrations', 'celebrations');
        Route::post('/celebrations/greeting', 'prepareGreeting');

        Route::get('/lapses', 'lapses');
        Route::get('/lapses/{installmentId}/follow-ups', 'followUps')->whereNumber('installmentId');
        Route::post('/lapses/{installmentId}/follow-ups', 'addFollowUp')->whereNumber('installmentId');
    });

    // Servicing, sales, client updates, reports, settings
    Route::controller(WorkspaceController::class)->group(function () {
        Route::get('/reviews', 'reviews');
        Route::post('/reviews', 'createReview');
        Route::post('/reviews/{id}/schedule', 'scheduleReview')->whereNumber('id');
        Route::post('/reviews/{id}/complete', 'completeReview')->whereNumber('id');
        Route::post('/reviews/{id}/skip', 'skipReview')->whereNumber('id');
        Route::post('/reviews/{id}/reopen', 'reopenReview')->whereNumber('id');

        Route::get('/deliveries', 'deliveries');
        Route::post('/deliveries/{id}/schedule', 'scheduleDelivery')->whereNumber('id');
        Route::post('/deliveries/{id}/delivered', 'markDelivered')->whereNumber('id');
        Route::post('/deliveries/{id}/signed', 'attachSigned')->whereNumber('id');

        Route::get('/after-sales', 'afterSales');
        Route::post('/after-sales', 'createAfterSale');
        Route::post('/after-sales/{id}/complete', 'completeAfterSale')->whereNumber('id');
        Route::post('/after-sales/{id}/reopen', 'reopenAfterSale')->whereNumber('id');
        Route::delete('/after-sales/{id}', 'removeAfterSale')->whereNumber('id');

        Route::get('/new-business', 'cases');
        Route::post('/new-business', 'createCase');
        Route::post('/new-business/{id}/stage', 'setStage')->whereNumber('id');
        Route::post('/new-business/{id}/requirements/{requirementId}/toggle', 'toggleRequirement')->whereNumber(['id', 'requirementId']);
        Route::post('/new-business/{id}/medical', 'setMedical')->whereNumber('id');

        Route::get('/pipeline', 'opportunities');
        Route::post('/pipeline', 'createOpportunity');
        Route::post('/pipeline/{id}/move', 'moveOpportunity')->whereNumber('id');
        Route::delete('/pipeline/{id}', 'removeOpportunity')->whereNumber('id');

        Route::get('/client-updates', 'clientUpdates');
        Route::post('/client-updates', 'saveClientUpdate');
        Route::post('/client-updates/{id}/send', 'sendClientUpdate')->whereNumber('id');
        Route::delete('/client-updates/{id}', 'removeClientUpdate')->whereNumber('id');
        Route::get('/client-updates/{id}/image', 'clientUpdateImage')->whereNumber('id');

        Route::get('/reports/overview', 'report');

        Route::get('/settings', 'getSettings');
        Route::put('/settings/profile', 'updateProfile');
        Route::put('/settings/automation', 'updateAutomation');
        Route::get('/settings/automation/status', 'automationStatus');
        Route::post('/settings/automation/run', 'runAutomation')->middleware('throttle:6,1');
        Route::post('/settings/automation/pause', 'pauseAutomation');
        Route::put('/settings/target', 'updateTarget');
        Route::put('/settings/plan-charges', 'updatePlanCharges');
        Route::get('/settings/imports', 'imports');
        Route::post('/settings/imports/preview', 'previewImport');
        Route::post('/settings/imports', 'runImport');
        Route::get('/settings/backups', 'backups');
        Route::post('/settings/backups', 'createBackup');
        Route::get('/settings/audit', 'audit');
    });

    // Policies
    Route::prefix('policies')->controller(PolicyController::class)->group(function () {
        Route::get('/', 'index');
        Route::get('/all', 'all');
        Route::get('/owners', 'owners');
        Route::post('/import', 'import');
        Route::post('/', 'store');
        Route::get('/{id}', 'show')->whereNumber('id');
        Route::put('/{id}', 'update')->whereNumber('id');
        Route::post('/{id}/status', 'changeStatus')->whereNumber('id');
        Route::post('/{id}/documents', 'addDocument')->whereNumber('id');
        Route::delete('/{id}/documents/{documentId}', 'removeDocument')->whereNumber(['id', 'documentId']);
    });

    // PRULink Peso Fund prices
    Route::get('/fund-prices', [PolicyController::class, 'fundPrices']);
    Route::post('/fund-prices/refresh', [PolicyController::class, 'refreshFundPrices'])->middleware('throttle:6,1');

    // Premium payments (installments of active policies)
    Route::prefix('payments')->controller(PolicyController::class)->group(function () {
        Route::get('/', 'payments');
        Route::get('/all', 'paymentsAll');
        Route::get('/summary', 'paymentsSummary');
        Route::post('/installments/{installmentId}', 'recordPayment')->whereNumber('installmentId');
        Route::post('/installments/{installmentId}/payments/{paymentId}/verify', 'verifyPayment')->whereNumber(['installmentId', 'paymentId']);
        Route::delete('/installments/{installmentId}/payments/{paymentId}', 'removePayment')->whereNumber(['installmentId', 'paymentId']);
    });
});
