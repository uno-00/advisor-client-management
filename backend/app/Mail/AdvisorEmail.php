<?php

namespace App\Mail;

use App\Models\User;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Address;
use Illuminate\Mail\Mailables\Attachment;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

/**
 * An email the advisor approved (Email Center) or a client update. Plain text, exactly as written and approved.
 * Sent from the configured mail account (MAIL_FROM_ADDRESS) under the advisor's name; replies go to the advisor.
 */
class AdvisorEmail extends Mailable
{
    /** @param  array{path: string, name: string, mime: string}|null  $image  picture of a client update, from the private disk */
    public function __construct(
        public readonly User $advisor,
        public readonly string $subjectLine,
        public readonly string $bodyText,
        public readonly ?array $image = null,
    ) {}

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
