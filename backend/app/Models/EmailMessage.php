<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** An individual email. pending_approval → approved → sent. Nothing is sent without approval (BR-SAFE-02). */
class EmailMessage extends Model
{
    use BelongsToUser;

    /** Same defaults as the database columns. */
    protected $attributes = ['kind' => 'general', 'source' => 'manual', 'status' => 'pending_approval'];

    protected $fillable = [
        'client_id', 'template_id', 'related_installment_id', 'to_email', 'subject', 'body', 'kind', 'source', 'status',
        'related_key', 'scheduled_for', 'approved_at', 'approved_by', 'sent_at', 'rejected_reason',
        'message_id', 'in_reply_to', 'references', 'thread_key',
    ];

    protected function casts(): array
    {
        return ['scheduled_for' => 'datetime', 'approved_at' => 'datetime', 'sent_at' => 'datetime'];
    }

    public function client(): BelongsTo
    {
        return $this->belongsTo(Client::class);
    }

    public function template(): BelongsTo
    {
        return $this->belongsTo(EmailTemplate::class);
    }
}
