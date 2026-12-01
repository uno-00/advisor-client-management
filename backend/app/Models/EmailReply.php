<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A client's reply to an email sent from AdvisorDesk, read from the advisor's mailbox (read-only). */
class EmailReply extends Model
{
    use BelongsToUser;

    protected $fillable = [
        'client_id', 'email_message_id', 'thread_key', 'message_id', 'references', 'from_email', 'from_name',
        'subject', 'body', 'full_body', 'attachment_names', 'received_at', 'read_at', 'imap_uid', 'imap_uidvalidity',
    ];

    protected function casts(): array
    {
        return ['attachment_names' => 'array', 'received_at' => 'datetime', 'read_at' => 'datetime'];
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }

    public function emailMessage(): BelongsTo
    {
        return $this->belongsTo(EmailMessage::class);
    }
}
