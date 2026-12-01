<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Email conversations (additive): clients' replies to emails sent from AdvisorDesk, read from the advisor's mailbox.
 * Outgoing emails get their own Message-ID so a reply can be matched to them and kept in the same thread.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('email_messages', function (Blueprint $table) {
            $table->string('message_id', 255)->nullable()->after('rejected_reason');   // <…@advisordesk> we set on send
            $table->string('in_reply_to', 255)->nullable()->after('message_id');      // Message-ID of the client reply answered
            $table->string('references', 2000)->nullable()->after('in_reply_to');
            $table->string('thread_key', 255)->nullable()->after('references');       // conversation = first email's Message-ID
            $table->index('message_id');
            $table->index(['user_id', 'thread_key']);
        });

        Schema::create('email_replies', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('client_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('email_message_id')->nullable()->constrained('email_messages')->nullOnDelete(); // the email replied to
            $table->string('thread_key', 255);
            $table->string('message_id', 255);
            $table->string('references', 2000)->nullable();
            $table->string('from_email', 254);
            $table->string('from_name', 160)->nullable();
            $table->string('subject', 255)->nullable();
            $table->mediumText('body');                 // the reply as plain text (quoted earlier mail removed)
            $table->mediumText('full_body')->nullable(); // with the quoted part, if any
            $table->json('attachment_names')->nullable(); // names only; files are never downloaded
            $table->timestamp('received_at');
            $table->timestamp('read_at')->nullable();
            $table->timestamps();

            $table->unique(['user_id', 'message_id']);
            $table->index(['user_id', 'thread_key']);
            $table->index(['user_id', 'read_at']);
        });

        Schema::table('advisor_settings', function (Blueprint $table) {
            // Where reading the mailbox continues from (only mail arriving after this is looked at).
            $table->unsignedBigInteger('imap_uidvalidity')->nullable()->after('automation_paused');
            $table->unsignedBigInteger('imap_last_uid')->nullable()->after('imap_uidvalidity');
            $table->timestamp('imap_checked_at')->nullable()->after('imap_last_uid');
            $table->string('imap_error', 255)->nullable()->after('imap_checked_at');
        });
    }

    public function down(): void
    {
        Schema::table('advisor_settings', fn (Blueprint $t) => $t->dropColumn(['imap_uidvalidity', 'imap_last_uid', 'imap_checked_at', 'imap_error']));
        Schema::dropIfExists('email_replies');
        Schema::table('email_messages', function (Blueprint $t) {
            $t->dropIndex(['message_id']);
            $t->dropIndex(['user_id', 'thread_key']);
            $t->dropColumn(['message_id', 'in_reply_to', 'references', 'thread_key']);
        });
    }
};
