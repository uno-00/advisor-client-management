<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Workspace: tasks/follow-ups and appointments. Either can name someone who isn't a saved client. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('tasks', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('client_id')->nullable()->constrained()->nullOnDelete();
            $table->string('contact_name', 120)->nullable();  // free text when not linked to a client
            $table->string('title', 160);
            $table->date('due_date');
            $table->time('due_time')->nullable();
            $table->string('priority', 6)->default('Medium');  // High | Medium | Low
            $table->string('status', 10)->default('Pending');  // Pending | Completed
            $table->string('category', 20);                    // Follow-up | Policy Review | Delivery | After Sales | Meeting | Admin
            $table->timestamp('completed_at')->nullable();
            $table->timestamps();

            $table->index(['user_id', 'status', 'due_date']);
        });

        Schema::create('appointments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('client_id')->nullable()->constrained()->nullOnDelete();
            $table->string('contact_name', 120)->nullable();
            $table->string('type', 16);                        // Meeting | Policy Review | Delivery
            $table->string('title', 160);
            $table->date('date');
            $table->time('time')->nullable();
            $table->string('detail', 300)->nullable();
            $table->timestamps();

            $table->index(['user_id', 'date']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('appointments');
        Schema::dropIfExists('tasks');
    }
};
