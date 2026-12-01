<?php

namespace App\Mail;

use App\Models\User;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Address;
use Illuminate\Mail\Mailables\Attachment;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Mail\Mailables\Headers;

/**
 * An email the advisor approved (Email Center) or a client update. Plain text, exactly as written and approved.
 * Sent from the configured mail account (MAIL_FROM_ADDRESS) under the advisor's name; replies go to the advisor.
 */
class AdvisorEmail extends Mailable
{
    /** @param  array{path: string, name: string, mime: string}|null  $image  picture of a client update, from the private disk */
    /**
     * @param  string|null  $messageId  our own Message-ID (without < >), so a client's reply can be matched to this email
     * @param  string|null  $inReplyTo  the client's Message-ID this email answers (keeps the conversation in one thread)
     * @param  array<int, string>  $references  earlier Message-IDs of the conversation
     */
    public function __construct(
        public readonly User $advisor,
        public readonly string $subjectLine,
        public readonly string $bodyText,
        public readonly ?array $image = null,
        public readonly ?string $messageId = null,
        public readonly ?string $inReplyTo = null,
        public readonly array $references = [],
    ) {}

    public function headers(): Headers
    {
        return new Headers(
            messageId: $this->messageId,
            references: array_values(array_unique(array_filter([...$this->references, $this->inReplyTo]))),
            text: $this->inReplyTo ? ['In-Reply-To' => "<{$this->inReplyTo}>"] : [],
        );
    }

    public function envelope(): Envelope
    {
        return new Envelope(
            from: new Address((string) config('mail.from.address'), $this->advisor->name),
            replyTo: [new Address($this->advisor->email, $this->advisor->name)],
            subject: $this->subjectLine,
        );
    }

    public function content(): Content
    {
        return new Content(text: 'mail.advisor-email', with: ['bodyText' => $this->bodyText]);
    }

    /** @return array<int, Attachment> */
    public function attachments(): array
    {
        return $this->image ? [Attachment::fromStorageDisk('local', $this->image['path'])->as($this->image['name'])->withMime($this->image['mime'])] : [];
    }

    /** True when a real mail service is configured (not the "log" stand-in that only writes emails to the log). */
    public static function deliveryConfigured(): bool
    {
        return ! in_array(config('mail.default'), ['log', 'array', null], true);
    }
}
