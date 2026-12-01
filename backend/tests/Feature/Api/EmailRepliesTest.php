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
        return $this->messages[$uid];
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
            12 => $this->raw('Rosa Lim <rosa@example.com>', 'Hello', 'A new email, not a reply'),               // from the client, not a reply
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

        // Seen in the app: Replies list, unread count, notification, the client's conversation.
        $this->getJson('/api/v1/email/replies')->assertJsonCount(1, 'data')->assertJsonPath('meta.unread', 1)->assertJsonPath('data.0.clientName', 'Rosa Lim');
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
        $this->getJson('/api/v1/email/replies')->assertJsonCount(0, 'data');
        $this->postJson("/api/v1/email/replies/{$reply->id}/read")->assertNotFound();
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
