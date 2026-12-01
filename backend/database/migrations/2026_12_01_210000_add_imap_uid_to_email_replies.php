<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Where each client message is in the mailbox, so its attachments can be opened later straight from the mailbox
 * (read-only; files are not stored unless the advisor saves one to the client's documents).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('email_replies', function (Blueprint $t) {
            $t->unsignedBigInteger('imap_uid')->nullable()->after('message_id');
            $t->unsignedBigInteger('imap_uidvalidity')->nullable()->after('imap_uid');
        });
    }

    public function down(): void
    {
        Schema::table('email_replies', fn (Blueprint $t) => $t->dropColumn(['imap_uid', 'imap_uidvalidity']));
    }
};
