<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Clients and prospects, with their tags, dependents/beneficiaries and private notes. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('clients', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('first_name', 60);
            $table->string('middle_name', 40)->nullable();
            $table->string('last_name', 60);
            $table->string('suffix', 10)->nullable();
            $table->string('sex', 10)->nullable();            // male | female | other
            $table->string('civil_status', 12)->nullable();   // single | married | widowed | separated | other
            $table->date('birth_date')->nullable();           // required for clients, optional for prospects
            $table->string('email', 254)->nullable();
            $table->string('phone', 20)->nullable();          // normalized PH mobile, e.g. 09171234567
            $table->string('address_line1', 120)->nullable();
            $table->string('city', 60)->nullable();
            $table->string('province', 60)->nullable();
            $table->string('zip', 4)->nullable();
            $table->string('occupation', 80)->nullable();
            $table->string('employer', 80)->nullable();
            $table->text('income_band')->nullable();          // sensitive: encrypted at rest (cast)
            $table->string('status', 12)->default('prospect'); // prospect | active | inactive
            $table->string('source', 60)->nullable();
            $table->date('client_since')->nullable();         // issue date of the first policy
            $table->date('last_contacted_at')->nullable();
            $table->timestamp('archived_at')->nullable();     // soft archive, restorable
            $table->timestamps();

            $table->index(['user_id', 'status']);
            $table->index(['user_id', 'last_name', 'first_name']);
            $table->index(['user_id', 'client_since']);
            $table->index(['user_id', 'archived_at']);
            $table->index('email');
            $table->index('phone');
        });

        Schema::create('client_tags', function (Blueprint $table) {
            $table->id();
            $table->foreignId('client_id')->constrained()->cascadeOnDelete();
            $table->string('tag', 30);
            $table->timestamps();

            $table->unique(['client_id', 'tag']);
            $table->index('tag');
        });

        Schema::create('dependents', function (Blueprint $table) {
            $table->id();
            $table->foreignId('client_id')->constrained()->cascadeOnDelete();
            $table->string('name', 80);
            $table->string('relationship', 10);               // spouse | child | parent | sibling | other
            $table->date('birth_date')->nullable();
            $table->boolean('is_beneficiary')->default(false);
            $table->unsignedTinyInteger('percent')->default(0); // 0–100, beneficiaries only
            $table->timestamps();
        });

        Schema::create('client_notes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('client_id')->constrained()->cascadeOnDelete();
            $table->text('body');                             // private: encrypted at rest (cast)
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('client_notes');
        Schema::dropIfExists('dependents');
        Schema::dropIfExists('client_tags');
        Schema::dropIfExists('clients');
    }
};
