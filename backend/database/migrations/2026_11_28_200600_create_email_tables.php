<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Email: templates, individual messages (draft → approved → sent; nothing is sent without approval, BR-SAFE-02),
 * and client updates (one message + optional picture to many clients).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('email_templates', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('name', 60);
            $table->string('category', 20);                    // birthday | anniversary | premium_reminder | policy_review | delivery | after_sales | general
            $table->string('subject', 150);
            $table->text('body');
            $table->timestamps();

            $table->unique(['user_id', 'name']);
        });

        Schema::create('email_messages', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('client_id')->constrained()->cascadeOnDelete();
            $table->foreignId('template_id')->nullable()->constrained('email_templates')->nullOnDelete();
            $table->foreignId('related_installment_id')->nullable()->constrained('installments')->nullOnDelete();
            $table->string('to_email', 254);
            $table->string('subject', 150);
            $table->text('body')->nullable();
            $table->string('kind', 20)->default('general');
            $table->string('source', 12)->default('manual');   // manual | automation | dashboard
            $table->string('status', 18)->default('pending_approval'); // pending_approval | approved | rejected | cancelled | sent
            // Idempotency key for automated/greeting drafts, e.g. birthday:<client>:<date> (BR-DUP).
            $table->string('related_key', 120)->nullable();
            $table->timestamp('scheduled_for')->nullable();
            $table->timestamp('approved_at')->nullable();
            $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('sent_at')->nullable();
            $table->string('rejected_reason', 200)->nullable();
            $table->timestamps();

            $table->index(['user_id', 'status']);
            $table->index('related_key');
        });

        Schema::create('client_updates', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('subject', 150);
            $table->text('body');
            $table->string('image_path', 255)->nullable();     // stored file (JPG/PNG ≤ 5 MB)
            $table->string('image_name', 160)->nullable();
            $table->string('image_mime', 40)->nullable();
            $table->unsignedInteger('image_size')->nullable();
            $table->string('status', 6)->default('draft');     // draft | sent
            $table->timestamp('sent_at')->nullable();
            $table->timestamps();

            $table->index(['user_id', 'status']);
        });

        Schema::create('client_update_recipients', function (Blueprint $table) {
            $table->foreignId('client_update_id')->constrained()->cascadeOnDelete();
            $table->foreignId('client_id')->constrained()->cascadeOnDelete();
            $table->timestamp('sent_at')->nullable();

            $table->primary(['client_update_id', 'client_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('client_update_recipients');
        Schema::dropIfExists('client_updates');
        Schema::dropIfExists('email_messages');
        Schema::dropIfExists('email_templates');
    }
};
