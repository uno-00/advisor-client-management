<?php

namespace Tests\Feature\Api;

use App\Mail\AdvisorEmail;
use App\Models\Client;
use App\Models\EmailMessage;
use App\Models\EmailReply;
use App\Models\User;
use App\Services\ReplyService;
use App\Support\ImapReader;
use App\Support\MimeMessage;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Tests\TestCase;

/** A mailbox in memory: uid => raw message. Read-only, like the real one. */
class FakeMailbox extends ImapReader
{
    public array $opened = [];

    public function __construct(public array $messages = [], public int $uidValidity = 7, public bool $fail = false) {}

    public function open(string $mailbox = 'INBOX'): array
    {
        if ($this->fail) {
            throw new RuntimeException('The mailbox did not answer in time.');
        }
        $this->opened[] = $mailbox;

        return ['uidvalidity' => $this->uidValidity, 'uidnext' => ($this->messages ? max(array_keys($this->messages)) : 0) + 1];
    }

    public function close(): void {}

    public function uidsSince(string $date): array
    {
        return array_keys($this->messages);
    }

    public function newUids(int $afterUid): array
    {
        return array_values(array_filter(array_keys($this->messages), fn ($u) => $u > $afterUid));
    }

    public function headers(array $uids): array
    {
        $out = [];
        foreach ($uids as $u) {
            $raw = str_replace("\r\n", "\n", $this->messages[$u]);
            $out[$u] = ['size' => strlen($raw), 'headers' => substr($raw, 0, (int) strpos($raw, "\n\n"))];
        }

        return $out;
    }

    public function message(int $uid): string
    {
        return $this->messages[$uid] ?? '';
    }

    public function uidByMessageId(string $messageId): ?int
    {
        foreach ($this->messages as $uid => $raw) {
            if (str_contains($raw, "Message-ID: <{$messageId}>")) {
                return $uid;
            }
        }

        return null;
    }
}

class EmailRepliesTest extends TestCase
{
    use RefreshDatabase;

    private User $u;

    private Client $c;

    private function raw(string $from, string $subject, string $body, ?string $inReplyTo = null, array $extra = []): string
    {
        $h = ["From: {$from}", "Subject: {$subject}", 'Date: '.now()->toRfc2822String(), 'Message-ID: <'.uniqid('m', true).'@mail.gmail.com>', 'Content-Type: text/plain; charset=UTF-8'];
        if ($inReplyTo) {
            $h[] = "In-Reply-To: <{$inReplyTo}>";
            $h[] = "References: <{$inReplyTo}>";
        }

        return implode("\r\n", array_merge($h, $extra))."\r\n\r\n".$body;
    }

    /** Sends an email from AdvisorDesk to the client and returns it (with its Message-ID). */
    private function sentEmail(): EmailMessage
    {
        $d = $this->postJson('/api/v1/email/drafts', ['clientIds' => [(string) $this->c->id], 'subject' => 'Your premium', 'body' => 'Hi Rosa'])->json('data.0');
        $this->postJson("/api/v1/email/drafts/{$d['id']}/approve")->assertNoContent();
        $this->postJson("/api/v1/email/drafts/{$d['id']}/send")->assertNoContent();

        return EmailMessage::findOrFail($d['id']);
    }

    private function setUpAdvisor(): void
    {
        Mail::fake();
        config(['mail.mailers.smtp.username' => 'advisor@gmail.com']);
        $this->u = User::factory()->create(['name' => 'Ana Reyes']);
        $this->actingAs($this->u);
        $this->c = $this->u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => 'active', 'birth_date' => '1985-01-01', 'email' => 'rosa@example.com']);
    }

    public function test_first_check_only_marks_the_starting_point_and_reads_nothing_old(): void
    {
        $this->setUpAdvisor();
        $box = new FakeMailbox([50 => $this->raw('Rosa Lim <rosa@example.com>', 'Old mail', 'old personal mail')]);
        $r = (new ReplyService($this->u))->fetch($box);

        $this->assertTrue($r['started']);
        $this->assertSame(0, EmailReply::count());
        $this->assertSame(50, $this->u->settingsOrDefault()->fresh()->imap_last_uid);
    }

    /** A client who answers before the very first check is not missed (and personal mail is still not stored). */
    public function test_first_check_still_picks_up_replies_to_advisordesk_emails(): void
    {
        $this->setUpAdvisor();
        $sent = $this->sentEmail(); // sent before the mailbox was ever checked
        $box = new FakeMailbox([
            40 => $this->raw('Friend <friend@example.com>', 'Lunch?', 'personal mail'),
            41 => $this->raw('Rosa Lim <rosa@example.com>', 'Re: Your premium', 'Quick reply po', $sent->message_id),
        ]);
        $r = (new ReplyService($this->u))->fetch($box);

        $this->assertTrue($r['started']);
        $this->assertSame(1, $r['saved']);
        $this->assertSame('Quick reply po', EmailReply::sole()->body);
        $this->assertSame(41, $this->u->settingsOrDefault()->fresh()->imap_last_uid);
    }

    public function test_only_replies_to_emails_sent_from_advisordesk_are_kept(): void
    {
        $this->setUpAdvisor();
        $box = new FakeMailbox([10 => $this->raw('x@example.com', 'old', 'old')]);
        (new ReplyService($this->u))->fetch($box); // starting point: uid 10

        $sent = $this->sentEmail();
        $this->assertNotEmpty($sent->message_id);
        $this->assertSame($sent->message_id, $sent->thread_key);
        Mail::assertSent(AdvisorEmail::class, fn (AdvisorEmail $m) => $m->messageId === $sent->message_id);

        $box->messages += [
            11 => $this->raw('Rosa Lim <rosa@example.com>', 'Re: Your premium', "Magbabayad po ako bukas.\n\nOn Tue, Dec 1, 2026 at 9:00 AM Ana Reyes <advisor@gmail.com> wrote:\n> Hi Rosa", $sent->message_id),
            12 => $this->raw('Friend <friend@example.com>', 'Hello', 'personal mail'),                           // not a client, not a reply
            13 => $this->raw('Stranger <s@example.com>', 'Re: something', 'hi', 'unknown@elsewhere.com'),         // reply to something else
            14 => $this->raw('Ana Reyes <advisor@gmail.com>', 'Re: Your premium', 'my own', $sent->message_id),  // own mail
            15 => $this->raw('Mail Delivery Subsystem <mailer-daemon@googlemail.com>', 'Delivery failed', 'x', $sent->message_id),
            16 => $this->raw('Rosa Lim <rosa@example.com>', 'Out of office', 'away', $sent->message_id, ['Auto-Submitted: auto-replied']),
        ];
        $r = (new ReplyService($this->u))->fetch($box);

        $this->assertSame(6, $r['looked']);
        $this->assertSame(1, $r['saved']);
        $reply = EmailReply::sole();
        $this->assertSame([$this->c->id, $sent->id, $sent->thread_key], [$reply->client_id, $reply->email_message_id, $reply->thread_key]);
        $this->assertSame('Magbabayad po ako bukas.', $reply->body);
        $this->assertStringContainsString('> Hi Rosa', $reply->full_body);
        $this->assertSame(16, $this->u->settingsOrDefault()->fresh()->imap_last_uid);

        // Seen in the app: Messages list, unread count, notification, the client's conversation.
        $this->getJson('/api/v1/messages')->assertJsonCount(1, 'data')->assertJsonPath('meta.unread', 1)->assertJsonPath('data.0.clientName', 'Rosa Lim');
        $this->getJson('/api/v1/system/status')->assertJsonPath('data.unreadReplies', 1);
        $this->assertTrue(collect($this->getJson('/api/v1/notifications')->json('data'))->contains(fn ($n) => $n['title'] === 'New reply from Rosa Lim'));
        $conv = $this->getJson("/api/v1/clients/{$this->c->id}/conversations")->assertOk()->json('data');
        $this->assertCount(1, $conv);
        $this->assertSame(['out', 'in'], array_column($conv[0]['items'], 'direction'));
        $this->assertSame(1, $conv[0]['unread']);

        // Checking again stores nothing twice.
        $this->assertSame(0, (new ReplyService($this->u))->fetch($box)['saved']);
    }

    public function test_answering_a_reply_from_advisordesk_keeps_the_thread(): void
    {
        $this->setUpAdvisor();
        $box = new FakeMailbox([1 => $this->raw('x@example.com', 'old', 'old')]);
        (new ReplyService($this->u))->fetch($box);
        $sent = $this->sentEmail();
        $box->messages[2] = $this->raw('Rosa Lim <rosa@example.com>', 'Re: Your premium', 'Pwede po bang next week?', $sent->message_id);
        (new ReplyService($this->u))->fetch($box);
        $reply = EmailReply::sole();

        $this->postJson("/api/v1/email/replies/{$reply->id}/reply", ['body' => ''])->assertStatus(422)->assertJsonValidationErrors(['body']);
        $this->travel(5)->minutes(); // the advisor answers a few minutes later
        $this->postJson("/api/v1/email/replies/{$reply->id}/reply", ['body' => 'Sige po, next week.', 'mode' => 'send'])->assertCreated()->assertJsonPath('data.status', 'sent');

        Mail::assertSent(AdvisorEmail::class, fn (AdvisorEmail $m) => $m->bodyText === 'Sige po, next week.' && $m->hasTo('rosa@example.com')
            && $m->inReplyTo === $reply->message_id && in_array($sent->message_id, $m->references, true) && $m->subjectLine === 'Re: Your premium');
        $answer = EmailMessage::latest('id')->first();
        $this->assertSame($sent->thread_key, $answer->thread_key);
        $this->assertNotNull($reply->fresh()->read_at);

        $conv = $this->getJson("/api/v1/clients/{$this->c->id}/conversations")->json('data');
        $this->assertCount(1, $conv);
        $this->assertSame(['out', 'in', 'out'], array_column($conv[0]['items'], 'direction'));

        // Save as draft instead: waits for approval like any email.
        $this->postJson("/api/v1/email/replies/{$reply->id}/reply", ['body' => 'Draft answer', 'mode' => 'draft'])->assertCreated()->assertJsonPath('data.status', 'pending_approval');
    }

    /** A client who writes first (not a reply) gets a conversation on the Messages page; only clients' addresses count. */
    public function test_emails_a_client_starts_show_on_the_messages_page_and_can_be_answered(): void
    {
        $this->setUpAdvisor();
        $box = new FakeMailbox([5 => $this->raw('Rosa Lim <rosa@example.com>', 'Old question', 'sent before the first check')]);
        (new ReplyService($this->u))->fetch($box); // first check: the client's older email is NOT imported
        $this->assertSame(0, EmailReply::count());

        $box->messages[6] = $this->raw('ROSA LIM <Rosa@Example.com>', 'Tanong po sa policy', 'Pwede po bang magpalit ng beneficiary?');
        $box->messages[7] = $this->raw('Friend <friend@example.com>', 'Lunch?', 'personal');
        $this->assertSame(1, (new ReplyService($this->u))->fetch($box)['saved']);
        $msg = EmailReply::sole();
        $this->assertSame([$this->c->id, null], [$msg->client_id, $msg->email_message_id]);
        $this->assertSame($msg->message_id, $msg->thread_key);

        // Messages page: the list, one conversation, read.
        $this->getJson('/api/v1/messages')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('meta.unread', 1)
            ->assertJsonPath('data.0.clientName', 'Rosa Lim')->assertJsonPath('data.0.subject', 'Tanong po sa policy')
            ->assertJsonPath('data.0.preview', 'Pwede po bang magpalit ng beneficiary?')->assertJsonPath('data.0.lastFrom', 'client');
        $this->getJson('/api/v1/messages?q=beneficiary')->assertJsonCount(1, 'data');
        $this->getJson('/api/v1/messages?q=nothing-like-this')->assertJsonCount(0, 'data');
        $this->assertTrue(collect($this->getJson('/api/v1/notifications')->json('data'))->contains(fn ($n) => $n['title'] === 'New message from Rosa Lim' && str_starts_with($n['href'], '/messages?thread=')));
        $thread = $this->getJson('/api/v1/messages/thread?key='.rawurlencode($msg->thread_key))->assertOk()
            ->assertJsonPath('data.client.name', 'Rosa Lim')->assertJsonPath('data.replyToId', (string) $msg->id)->json();
        $this->assertCount(1, $thread['data']['items']);
        $this->getJson('/api/v1/messages/thread?key=unknown')->assertNotFound();

        // The advisor answers; the client's next email (a reply to that answer) stays in the same conversation.
        $this->travel(5)->minutes();
        $this->postJson("/api/v1/email/replies/{$msg->id}/reply", ['body' => 'Opo, pwede po.', 'mode' => 'send'])->assertCreated();
        $answer = EmailMessage::latest('id')->first();
        $this->assertSame([$msg->message_id, $msg->thread_key, 'Re: Tanong po sa policy'], [$answer->in_reply_to, $answer->thread_key, $answer->subject]);
        $this->travel(5)->minutes();
        $box->messages[8] = $this->raw('Rosa Lim <rosa@example.com>', 'Re: Tanong po sa policy', 'Salamat po!', $answer->message_id);
        (new ReplyService($this->u))->fetch($box);
        $items = $this->getJson('/api/v1/messages/thread?key='.rawurlencode($msg->thread_key))->json('data.items');
        $this->assertSame(['in', 'out', 'in'], array_column($items, 'direction'));
        $this->assertCount(1, $this->getJson('/api/v1/messages')->json('data'));

        $this->postJson('/api/v1/messages/thread/read', ['key' => $msg->thread_key])->assertNoContent();
        $this->getJson('/api/v1/messages')->assertJsonPath('meta.unread', 0);
    }

    /** A client's email with files: a PDF, a picture and an HTML file (which must never open in the browser). */
    private function withFiles(string $from, string $subject): string
    {
        $part = fn (string $type, string $name, string $bytes) => "--B1\r\nContent-Type: {$type}; name=\"{$name}\"\r\nContent-Disposition: attachment; filename=\"{$name}\"\r\nContent-Transfer-Encoding: base64\r\n\r\n".chunk_split(base64_encode($bytes))."\r\n";

        return "From: {$from}\r\nSubject: {$subject}\r\nDate: ".now()->toRfc2822String()."\r\nMessage-ID: <".uniqid('f', true)."@mail.gmail.com>\r\nContent-Type: multipart/mixed; boundary=\"B1\"\r\n\r\n"
            ."--B1\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\nHere is my ID and receipt po.\r\n"
            .$part('application/pdf', 'resibo.pdf', "%PDF-1.4\nreceipt")
            .$part('image/png', 'valid id.png', "\x89PNG\r\n\x1A\nimage-bytes")
            .$part('text/html', 'page.html', '<script>alert(1)</script>')
            ."--B1--\r\n";
    }

    /** Attachments open straight from the mailbox (not stored) and can be saved to the client's documents. */
    public function test_attachments_open_from_the_mailbox_and_can_be_saved_to_the_client(): void
    {
        $this->setUpAdvisor();
        $box = new FakeMailbox([]);
        (new ReplyService($this->u))->fetch($box);
        $box->messages[3] = $this->withFiles('Rosa Lim <rosa@example.com>', 'Requirements');
        (new ReplyService($this->u))->fetch($box);
        $msg = EmailReply::sole();
        $this->assertSame(['resibo.pdf', 'valid id.png', 'page.html'], $msg->attachment_names);
        $this->assertSame(3, $msg->imap_uid);
        $this->assertSame('Here is my ID and receipt po.', $msg->body);
        $this->app->instance(ImapReader::class, $box);

        // PDFs and pictures open in the browser; an HTML file only downloads (never runs on the site).
        $pdf = $this->get("/api/v1/email/replies/{$msg->id}/attachments/0")->assertOk()->assertHeader('Content-Type', 'application/pdf')->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->assertSame("%PDF-1.4\nreceipt", $pdf->getContent());
        $this->assertStringStartsWith('inline', $pdf->headers->get('Content-Disposition'));
        $this->assertStringContainsString('valid id.png', $this->get("/api/v1/email/replies/{$msg->id}/attachments/1")->assertOk()->assertHeader('Content-Type', 'image/png')->headers->get('Content-Disposition'));
        $html = $this->get("/api/v1/email/replies/{$msg->id}/attachments/2")->assertOk()->assertHeader('Content-Type', 'application/octet-stream');
        $this->assertStringStartsWith('attachment', $html->headers->get('Content-Disposition'));
        $this->get("/api/v1/email/replies/{$msg->id}/attachments/9")->assertNotFound();

        // Save to the client's documents: same rules as an upload.
        $this->postJson("/api/v1/email/replies/{$msg->id}/attachments/0/save", ['category' => 'financial'])->assertCreated()->assertJsonPath('data.name', 'resibo.pdf');
        $doc = $this->c->documents()->sole();
        $this->assertSame(['financial', 'application/pdf'], [$doc->category, $doc->mime_type]);
        $this->assertSame("%PDF-1.4\nreceipt", Storage::disk('local')->get($doc->stored_path));
        $this->postJson("/api/v1/email/replies/{$msg->id}/attachments/2/save", ['category' => 'other'])->assertUnprocessable();
        $this->assertSame(1, $this->c->documents()->count());

        // Older messages (saved before the mailbox position was kept) are found by their Message-ID.
        $msg->update(['imap_uid' => null]);
        $this->get("/api/v1/email/replies/{$msg->id}/attachments/0")->assertOk();

        // Deleted in Gmail: a clear message instead of a file.
        $box->messages = [];
        $this->getJson("/api/v1/email/replies/{$msg->id}/attachments/0")->assertNotFound()->assertJsonPath('message', 'This email is no longer in your mailbox, so the file cannot be opened.');

        // Another advisor cannot open it.
        $this->actingAs(User::factory()->create());
        $this->get("/api/v1/email/replies/{$msg->id}/attachments/0")->assertNotFound();
    }

    /** Philippine senders' times (+0800) are stored correctly, so the conversation alternates in the right order. */
    public function test_reply_times_with_a_timezone_keep_the_conversation_in_order(): void
    {
        $this->setUpAdvisor();
        $this->travelTo(Carbon::parse('2026-12-01 07:09:00', 'UTC'));
        $box = new FakeMailbox([1 => $this->raw('x@example.com', 'old', 'old')]);
        (new ReplyService($this->u))->fetch($box);
        $sent = $this->sentEmail(); // 15:09 Manila

        // Client answers at 15:12 Manila; the Date header carries +0800.
        $box->messages[2] = str_replace('Date: '.now()->toRfc2822String(), 'Date: Tue, 1 Dec 2026 15:12:00 +0800', $this->raw('Rosa Lim <rosa@example.com>', 'Re: Your premium', 'Sige po', $sent->message_id));
        $this->travelTo(Carbon::parse('2026-12-01 07:13:00', 'UTC'));
        (new ReplyService($this->u))->fetch($box);
        $this->assertSame('2026-12-01 07:12:00', EmailReply::sole()->received_at->format('Y-m-d H:i:s'));

        $this->travelTo(Carbon::parse('2026-12-01 07:15:00', 'UTC'));
        $this->postJson('/api/v1/email/replies/'.EmailReply::sole()->id.'/reply', ['body' => 'Salamat!', 'mode' => 'send'])->assertCreated();

        $items = $this->getJson("/api/v1/clients/{$this->c->id}/conversations")->json('data.0.items');
        $this->assertSame(['out', 'in', 'out'], array_column($items, 'direction'));
    }

    /** The open app asks often: a check right after another one does not open the mailbox again. */
    public function test_frequent_checks_are_skipped_when_the_mailbox_was_just_checked(): void
    {
        $this->setUpAdvisor();
        $box = new FakeMailbox([1 => $this->raw('x@example.com', 'old', 'old')]);
        (new ReplyService($this->u))->fetch($box); // first check
        $this->assertCount(1, $box->opened);

        (new ReplyService($this->u))->fetch($box, 15);
        $this->assertCount(1, $box->opened, 'skipped: checked less than 15 seconds ago');

        $this->travel(20)->seconds();
        (new ReplyService($this->u))->fetch($box, 15);
        $this->assertCount(2, $box->opened);
    }

    public function test_mailbox_errors_never_break_anything_and_other_advisors_see_nothing(): void
    {
        $this->setUpAdvisor();
        $r = (new ReplyService($this->u))->fetch(new FakeMailbox([], 7, true));
        $this->assertSame('The mailbox did not answer in time.', $r['error']);
        $this->assertSame('The mailbox did not answer in time.', $this->u->settingsOrDefault()->fresh()->imap_error);

        // Without an email account set up, the scheduled check simply does nothing.
        $this->assertSame(['started' => false, 'looked' => 0, 'saved' => 0, 'error' => null], (new ReplyService($this->u))->fetch());

        $reply = new EmailReply(['client_id' => $this->c->id, 'thread_key' => 't', 'message_id' => 'm@x', 'from_email' => 'rosa@example.com', 'body' => 'hi', 'received_at' => now()]);
        $reply->user_id = $this->u->id;
        $reply->save();
        $this->actingAs(User::factory()->create());
        $this->getJson('/api/v1/messages')->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/messages/thread?key=t')->assertNotFound();
        $this->postJson("/api/v1/email/replies/{$reply->id}/reply", ['body' => 'x', 'mode' => 'draft'])->assertNotFound();
        $this->getJson("/api/v1/clients/{$this->c->id}/conversations")->assertNotFound();
    }

    public function test_mime_reader_handles_multipart_encodings_and_quotes(): void
    {
        $raw = "From: =?UTF-8?B?Um9zYSBMaW0=?= <rosa@example.com>\r\nSubject: =?UTF-8?Q?Re:_Salamat_po?=\r\nContent-Type: multipart/mixed; boundary=\"mix\"\r\n\r\n"
            ."--mix\r\nContent-Type: multipart/alternative; boundary=\"alt\"\r\n\r\n"
            ."--alt\r\nContent-Type: text/plain; charset=\"ISO-8859-1\"\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nSalamat po! Caf=E9.\r\n\r\n> earlier\r\n"
            ."--alt\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n".base64_encode('<p>ignored</p>')."\r\n--alt--\r\n"
            ."--mix\r\nContent-Type: application/pdf; name=\"receipt.pdf\"\r\nContent-Disposition: attachment; filename=\"receipt.pdf\"\r\nContent-Transfer-Encoding: base64\r\n\r\nJVBERi0=\r\n--mix--\r\n";
        $m = MimeMessage::parse($raw);
        $this->assertSame('Rosa Lim <rosa@example.com>', $m->header('from'));
        $this->assertSame('Re: Salamat po', $m->header('subject'));
        $this->assertSame("Salamat po! Café.\n\n> earlier", $m->text);
        $this->assertSame(['receipt.pdf'], $m->attachments);
        $this->assertSame('Salamat po! Café.', MimeMessage::withoutQuote($m->text));

        $html = MimeMessage::parse("Content-Type: text/html; charset=UTF-8\r\n\r\n<div>Hi Ma'am<br>Noted po</div><script>alert(1)</script><blockquote class=\"gmail_quote\">old</blockquote>");
        $this->assertSame("Hi Ma'am\nNoted po", $html->text);
    }
}
