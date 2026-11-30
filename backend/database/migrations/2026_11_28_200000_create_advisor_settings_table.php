<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * One settings row per advisor: monthly sales target, anticipated-lapse threshold, reminder timings.
 * "Require approval before any email is sent" is always on and therefore not stored (BR-SAFE-02).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('advisor_settings', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->unique()->constrained()->cascadeOnDelete();
            $table->unsignedBigInteger('monthly_ape_target_cents')->default(0);
            $table->unsignedTinyInteger('lapse_threshold_days')->default(5);
            // { birthdays: {enabled, days[]}, anniversaries: …, premiumReminders: …, policyReviews: … }
            $table->json('reminder_rules')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('advisor_settings');
    }
};
