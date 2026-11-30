<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Servicing: policy reviews, policy deliveries, after-sales follow-ups. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('policy_reviews', function (Blueprint $table) {
            $table->id();
            $table->foreignId('policy_id')->constrained()->cascadeOnDelete();
            $table->date('due_date');
            $table->string('status', 12)->default('to_schedule'); // to_schedule | scheduled | completed | skipped
            $table->date('scheduled_date')->nullable();
            $table->date('completed_date')->nullable();
            $table->string('outcome', 100)->nullable();
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index(['status', 'due_date']);
        });

        Schema::create('policy_deliveries', function (Blueprint $table) {
            $table->id();
            $table->foreignId('policy_id')->unique()->constrained()->cascadeOnDelete();
            $table->string('status', 16)->default('for_delivery'); // for_delivery | scheduled | delivered | signed_returned
            $table->string('method', 10)->default('in_person');    // in_person | courier | email
            $table->date('scheduled_date')->nullable();
            $table->date('delivered_date')->nullable();
            $table->string('notes', 500)->nullable();
            $table->timestamps();

            $table->index('status');
        });

        Schema::create('after_sales', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('client_id')->constrained()->cascadeOnDelete();
            $table->foreignId('policy_id')->nullable()->constrained()->nullOnDelete();
            $table->string('type', 24);                       // welcome_call | thank_you | check_in | service_request | customer_info_update | claim_assistance
            $table->string('status', 6)->default('open');     // open | done
            $table->date('due_date');
            $table->date('completed_date')->nullable();
            $table->string('notes', 500)->nullable();
            $table->timestamps();

            $table->index(['user_id', 'status', 'due_date']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('after_sales');
        Schema::dropIfExists('policy_deliveries');
        Schema::dropIfExists('policy_reviews');
    }
};
