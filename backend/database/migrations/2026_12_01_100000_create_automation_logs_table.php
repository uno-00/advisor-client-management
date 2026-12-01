<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Automation (additive): one row per thing the daily automation created, so re-running it never creates the same
 * draft or task twice (BR-DUP-02), plus the advisor's "pause all automation" switch.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('automation_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('rule', 20);                 // birthday | anniversary | premium_due | premium_late | auto_debit | lapse | review | scheduled_send | resolved
            $table->string('subject_key', 120);         // e.g. prem-due:123:15, birthday:9:2026-12-08
            $table->string('outcome', 20);              // draft | task | sent | cancelled
            $table->string('detail', 255)->nullable();
            $table->timestamp('created_at')->useCurrent();

            $table->unique(['user_id', 'subject_key']);
            $table->index(['user_id', 'created_at']);
        });

        Schema::table('advisor_settings', function (Blueprint $table) {
            $table->boolean('automation_paused')->default(false)->after('reminder_rules');
        });
    }

    public function down(): void
    {
        Schema::table('advisor_settings', fn (Blueprint $table) => $table->dropColumn('automation_paused'));
        Schema::dropIfExists('automation_logs');
    }
};
