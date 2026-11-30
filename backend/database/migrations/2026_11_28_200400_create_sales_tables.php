<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Sales: new-business applications with their requirement checklist, and the pipeline. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('new_business_cases', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('client_id')->constrained()->restrictOnDelete();
            $table->string('product_name', 80);
            $table->string('product_type', 20);
            $table->unsignedBigInteger('ape_cents');
            $table->string('stage', 14)->default('submitted'); // submitted | requirements | underwriting | approved | issued | declined
            $table->date('submitted_date');
            $table->string('notes', 500)->nullable();
            $table->timestamps();

            $table->index(['user_id', 'stage']);
        });

        Schema::create('new_business_requirements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('case_id')->constrained('new_business_cases')->cascadeOnDelete();
            $table->string('key', 20);                        // application | valid_id | medical | initial_premium
            $table->string('label', 60);
            // false = not needed for this client (e.g. no medical exam for a healthy client)
            $table->boolean('required')->default(true);
            $table->boolean('received')->default(false);
            $table->timestamp('received_at')->nullable();
            $table->timestamps();

            $table->unique(['case_id', 'key']);
        });

        Schema::create('opportunities', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('client_id')->constrained()->cascadeOnDelete();
            $table->string('title', 120);
            $table->string('stage', 16)->default('lead');     // lead … closed_won | closed_lost
            $table->unsignedBigInteger('expected_premium_cents');
            $table->unsignedTinyInteger('probability')->default(10);
            $table->string('lost_reason', 200)->nullable();
            $table->timestamps();

            $table->index(['user_id', 'stage']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('opportunities');
        Schema::dropIfExists('new_business_requirements');
        Schema::dropIfExists('new_business_cases');
    }
};
