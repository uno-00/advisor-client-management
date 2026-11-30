<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * One table for every uploaded file: client documents, policy documents, payment receipts,
 * signed delivery acknowledgements (polymorphic owner). Files live on a private disk, never in the DB.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('documents', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->morphs('documentable');                    // Client | Policy | Payment | PolicyDelivery
            $table->string('category', 20);                    // id | application | medical | financial | contract | illustration | receipt | signed_acknowledgement | other
            $table->string('original_name', 160);
            $table->string('stored_path', 255)->nullable();    // null until file storage is configured
            $table->string('mime_type', 100);
            $table->unsignedInteger('size_bytes');             // ≤ 5 MB enforced in validation
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('documents');
    }
};
