<?php

namespace App\Services;

use App\Exceptions\BusinessRuleException;
use App\Models\AdvisorSetting;
use App\Models\Client;
use App\Models\EmailMessage;
use App\Models\EmailReply;
use App\Models\User;
use App\Support\Errors;
use App\Support\ImapReader;
use App\Support\MimeMessage;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Throwable;

/**
 * Email conversations started in AdvisorDesk:
 *  - fetch(): reads the advisor's mailbox (read-only) and keeps ONLY the replies to emails AdvisorDesk sent, matched
 *    by their In-Reply-To / References headers. Nothing older than the first check is ever read: the first check
 *    only records where the inbox is, so personal mail is never imported. Nothing in the mailbox changes.
 *  - reply(): the advisor answers a client's reply from AdvisorDesk, in the same thread.
 *  - conversations(): a client's emails and replies, grouped by conversation.
 */
class ReplyService
{
    /** At most this many new messages are looked at per check (the rest wait for the next one). */
    private const BATCH = 300;

    /** Replies larger than this are kept with a note instead of their text. */
    private const MAX_BYTES = 10 * 1024 * 1024;

    public function __construct(private readonly User $user) {}

    public static function mailboxConfigured(): bool
    {
        return config('mail.default') === 'smtp' && config('mail.mailers.smtp.username') && config('mail.mailers.smtp.password');
    }

    /** imap.gmail.com for Gmail, imap.hostinger.com for a Hostinger mailbox (IMAP_HOST overrides). */
    public static function imapHost(): string
    {
        return (string) (config('advisordesk.imap_host') ?: preg_replace('/^smtp\./', 'imap.', (string) config('mail.mailers.smtp.host')));
    }

    /** The advisor's mailbox (the sending account), read-only. */
    private static function reader(): ImapReader
    {
        return new ImapReader(self::imapHost(), (int) config('advisordesk.imap_port', 993), (string) config('mail.mailers.smtp.username'), (string) config('mail.mailers.smtp.password'));
    }

    /** @return array{started: bool, looked: int, saved: int, error: ?string} */
    public function fetch(?ImapReader $imap = null, int $minSeconds = 0): array
    {
        $out = ['started' => false, 'looked' => 0, 'saved' => 0, 'error' => null];
        if (! $imap && ! self::mailboxConfigured()) {
            return $out;
        }
        $s = $this->user->settingsOrDefault();
        // The open app asks every ~20 s and the server every minute: skip when checked a moment ago, and never let
        // two checks run at once (the second simply returns).
        if ($minSeconds > 0 && $s->imap_checked_at && $s->imap_checked_at->greaterThan(now()->subSeconds($minSeconds))) {
            return $out;
        }
        $lock = Cache::lock("imap-fetch:{$this->user->id}", 120);
        if (! $lock->get()) {
            return $out;
        }
        try {
            return $this->fetchLocked($imap, $s, $out);
        } finally {
            $lock->release();
        }
    }

    private function fetchLocked(?ImapReader $imap, AdvisorSetting $s, array $out): array
    {
        $own = strtolower((string) config('mail.mailers.smtp.username'));
        $imap ??= self::reader();
        try {
            $box = $imap->open();
            // First check (or the mailbox was rebuilt): only remember where the inbox is. Nothing older is read.
            if (! $s->imap_uidvalidity || (int) $s->imap_uidvalidity !== $box['uidvalidity'] || $s->imap_last_uid === null) {
                // Replies to emails AdvisorDesk has already sent (since the first of them) are still picked up, so a quick
                // reply that arrived before this first check is not missed. Only those are kept; other mail is not read.
                $first = EmailMessage::ownedBy($this->user)->where('status', 'sent')->whereNotNull('message_id')->min('sent_at');
                if ($first) {
                    $since = Carbon::parse($first)->subDay()->toDateString();
                    $uids = array_slice(array_values(array_filter($imap->uidsSince($since), fn ($u) => $u < $box['uidnext'])), -self::BATCH);
                    $out['looked'] = count($uids);
                    foreach ($imap->headers($uids) as $uid => $m) {
                        $out['saved'] += (int) $this->keep($imap, $uid, $m, $box, $own, allowNew: false);
                    }
                }
                $s->update(['imap_uidvalidity' => $box['uidvalidity'], 'imap_last_uid' => max(0, $box['uidnext'] - 1), 'imap_checked_at' => now(), 'imap_error' => null]);
                $out['started'] = true;

                return $out;
            }
            $uids = array_slice($imap->newUids((int) $s->imap_last_uid), 0, self::BATCH);
            $out['looked'] = count($uids);
            $last = (int) $s->imap_last_uid;
            foreach ($imap->headers($uids) as $uid => $m) {
                $last = max($last, $uid);
                $out['saved'] += (int) $this->keep($imap, $uid, $m, $box, $own);
            }
            $s->update(['imap_last_uid' => $last, 'imap_checked_at' => now(), 'imap_error' => null]);
        } catch (Throwable $e) {
            report($e);
            $out['error'] = mb_substr($e->getMessage(), 0, 250);
            $s->update(['imap_checked_at' => now(), 'imap_error' => $out['error']]);
        } finally {
            $imap->close();
        }

        return $out;
    }

    /** Stores the message when it is a client's reply to an email AdvisorDesk sent; anything else is ignored. */
    private function keep(ImapReader $imap, int $uid, array $m, array $box, string $own, bool $allowNew = true): bool
    {
        $h = MimeMessage::parseHeaders($m['headers']);
        $from = MimeMessage::address($h['from'] ?? '');
        $auto = strtolower($h['auto-submitted'] ?? 'no');
        if ($from['email'] === '' || $from['email'] === $own || preg_match('/^(mailer-daemon|postmaster)@/', $from['email']) || ($auto !== '' && $auto !== 'no')) {
            return false; // own mail, bounces, out-of-office
        }
        $refs = array_merge(MimeMessage::messageIds($h['in-reply-to'] ?? ''), MimeMessage::messageIds($h['references'] ?? ''));
        $messageId = MimeMessage::messageIds($h['message-id'] ?? '')[0] ?? "uid-{$uid}@{$box['uidvalidity']}";
        // 1) A reply to an email AdvisorDesk sent (matched by In-Reply-To / References).
        $original = $refs ? EmailMessage::ownedBy($this->user)->whereIn('message_id', $refs)->where('status', 'sent')->orderByDesc('sent_at')->first() : null;
        if ($original) {
            $client = $original->client_id ? Client::find($original->client_id) : null;
            $threadKey = $original->thread_key ?: $original->message_id;
        } else {
            // 2) An email a client wrote first: only from the exact address of one of the advisor's clients.
            if (! $allowNew) {
                return false;
            }
            $client = Client::ownedBy($this->user)->whereNull('archived_at')->whereRaw('LOWER(email) = ?', [$from['email']])->orderBy('id')->first();
            if (! $client) {
                return false; // not from a client and not a reply to AdvisorDesk: never stored
            }
            // A follow-up to the client's own earlier message stays in that conversation.
            $earlier = $refs ? EmailReply::ownedBy($this->user)->whereIn('message_id', $refs)->first() : null;
            $threadKey = $earlier?->thread_key ?? $messageId;
        }
        if (EmailReply::ownedBy($this->user)->where('message_id', $messageId)->exists()) {
            return false;
        }
        $mime = $m['size'] > self::MAX_BYTES ? null : MimeMessage::parse($imap->message($uid));
        $full = $mime?->text ?? '(This reply is too large to show here. Open it in Gmail.)';
        $visible = MimeMessage::withoutQuote($full);
        // The Date header carries the sender's offset (e.g. +0800): convert to the app's timezone (UTC) before saving,
        // or the stored time would be off by that offset.
        $received = rescue(fn () => Carbon::parse($h['date'] ?? 'now'), now(), false)->setTimezone(config('app.timezone'));
        // A reply comes after the email it answers (another server's clock may be off), and never in the future.
        if ($original?->sent_at && $received->lessThan($original->sent_at)) {
            $received = $original->sent_at->copy()->addSecond();
        }
        $r = new EmailReply([
            'client_id' => $client?->id,
            'email_message_id' => $original?->id,
            'thread_key' => mb_substr($threadKey, 0, 255),
            'message_id' => mb_substr($messageId, 0, 255),
            'imap_uid' => $uid,
            'imap_uidvalidity' => $box['uidvalidity'],
            'references' => mb_substr(implode(' ', $refs), 0, 2000),
            'from_email' => mb_substr($from['email'], 0, 254),
            'from_name' => mb_substr($from['name'], 0, 160) ?: null,
            'subject' => mb_substr($h['subject'] ?? '', 0, 255) ?: null,
            'body' => $visible,
            'full_body' => $visible !== $full ? $full : null,
            'attachment_names' => $mime?->attachments ?: null,
            'received_at' => $received->isFuture() ? now() : $received,
        ]);
        $r->user_id = $this->user->id;
        $r->save();
        ActivityFeed::push($this->user, 'email', ($original ? 'Reply received from ' : 'New email from ').($client ? ClientService::fullName($client) : $from['email']).': '.($r->subject ?? '(no subject)'), $client?->id);

        return true;
    }

    // ------------------------------------------------------------------ reading

    public static function present(EmailReply $r): array
    {
        return array_filter([
            'id' => (string) $r->id,
            'clientId' => $r->client_id ? (string) $r->client_id : null,
            'clientName' => $r->client ? ClientService::fullName($r->client) : null,
            'fromEmail' => $r->from_email,
            'fromName' => $r->from_name,
            'subject' => $r->subject ?? '(no subject)',
            'body' => $r->body,
            'fullBody' => $r->full_body,
            'attachments' => $r->attachment_names ?: null,
            'receivedAt' => $r->received_at->toIso8601String(),
            'read' => $r->read_at !== null,
            'emailId' => $r->email_message_id ? (string) $r->email_message_id : null,
            'threadKey' => $r->thread_key,
        ], fn ($v) => $v !== null);
    }

    public function find(string $id): EmailReply
    {
        return EmailReply::ownedBy($this->user)->with('client')->find($id) ?? throw (new ModelNotFoundException)->setModel(EmailReply::class);
    }

    /** Email Center → Replies (newest first). */
    public function list(array $p): array
    {
        $q = EmailReply::ownedBy($this->user)->with('client')->orderByDesc('received_at');
        if (($p['status'] ?? 'all') === 'unread') {
            $q->whereNull('read_at');
        }
        $search = mb_strtolower(trim((string) ($p['q'] ?? '')));

        return $q->limit(300)->get()->map(fn ($r) => self::present($r))
            ->filter(fn ($r) => $search === '' || str_contains(mb_strtolower(($r['clientName'] ?? '').' '.$r['fromEmail'].' '.$r['subject'].' '.$r['body']), $search))
            ->values()->all();
    }

    public function unreadCount(): int
    {
        return EmailReply::ownedBy($this->user)->whereNull('read_at')->count();
    }

    public function markRead(EmailReply $r): void
    {
        $r->read_at ??= now();
        $r->save();
    }

    public function markClientRead(Client $c): void
    {
        EmailReply::ownedBy($this->user)->where('client_id', $c->id)->whereNull('read_at')->update(['read_at' => now()]);
    }

    /** A client's conversations: every email to them and every reply from them, grouped by thread, newest first. */
    /** A client's conversations: every email to them and every message from them, grouped by thread, newest first. */
    public function conversations(Client $c): array
    {
        $emails = EmailMessage::ownedBy($this->user)->where('client_id', $c->id)->whereNotIn('status', ['cancelled', 'rejected'])->get();
        $replies = EmailReply::ownedBy($this->user)->where('client_id', $c->id)->get();

        return $this->threads($emails, $replies);
    }

    /**
     * Messages page: every conversation in which a client wrote (replies and emails they started), newest first.
     * Conversations with only our own emails stay in Email Center.
     */
    public function messageThreads(array $p): array
    {
        $replies = EmailReply::ownedBy($this->user)->with('client')->get();
        $keys = $replies->pluck('thread_key')->unique()->all();
        $emails = $keys ? EmailMessage::ownedBy($this->user)->whereIn('thread_key', $keys)->whereNotIn('status', ['cancelled', 'rejected'])->get() : collect();
        $clients = $replies->pluck('client', 'thread_key');
        $search = mb_strtolower(trim((string) ($p['q'] ?? '')));
        $rows = [];
        foreach ($this->threads($emails, $replies) as $t) {
            $client = $clients->get($t['key']);
            $first = collect($t['items'])->firstWhere('direction', 'in');
            $last = end($t['items']);
            $row = array_filter([
                'key' => $t['key'],
                'clientId' => $client ? (string) $client->id : null,
                'clientName' => $client ? ClientService::fullName($client) : ($first['fromName'] ?? 'Unknown sender'),
                'clientEmail' => $client?->email ?? ($first['fromEmail'] ?? null),
                'subject' => $t['subject'],
                'lastAt' => $t['lastAt'],
                'unread' => $t['unread'],
                'preview' => mb_substr(preg_replace('/\s+/', ' ', $last['body']), 0, 140),
                'lastFrom' => $last['direction'] === 'out' ? 'you' : 'client',
            ], fn ($v) => $v !== null);
            if (($p['status'] ?? 'all') === 'unread' && ! $t['unread']) {
                continue;
            }
            if ($search !== '') {
                $hay = mb_strtolower($row['clientName'].' '.($row['clientEmail'] ?? '').' '.$t['subject'].' '.implode(' ', array_column($t['items'], 'body')));
                if (! str_contains($hay, $search)) {
                    continue;
                }
            }
            $rows[] = $row;
        }

        return $rows;
    }

    /** One conversation of the Messages page, with its client. */
    public function messageThread(string $key): array
    {
        $replies = EmailReply::ownedBy($this->user)->with('client')->where('thread_key', $key)->get();
        if ($replies->isEmpty()) {
            throw (new ModelNotFoundException)->setModel('Conversation');
        }
        $emails = EmailMessage::ownedBy($this->user)->where('thread_key', $key)->whereNotIn('status', ['cancelled', 'rejected'])->get();
        $thread = $this->threads($emails, $replies)[0];
        $client = $replies->first()->client;

        return $thread + ['client' => array_filter([
            'id' => $client ? (string) $client->id : null,
            'name' => $client ? ClientService::fullName($client) : ($replies->first()->from_name ?: $replies->first()->from_email),
            'firstName' => $client?->first_name,
            'email' => $client?->email ?? $replies->first()->from_email,
        ], fn ($v) => $v !== null)];
    }

    public function markThreadRead(string $key): void
    {
        EmailReply::ownedBy($this->user)->where('thread_key', $key)->whereNull('read_at')->update(['read_at' => now()]);
    }

    /** Groups emails (ours) and messages (the client's) into conversations, each oldest message first. */
    private function threads($emails, $replies): array
    {
        $threads = [];
        foreach ($emails as $e) {
            $key = $e->thread_key ?: "email:{$e->id}";
            $at = ($e->sent_at ?? $e->scheduled_for ?? $e->created_at)->toIso8601String();
            $threads[$key]['items'][] = [
                'id' => "out-{$e->id}", 'direction' => 'out', 'emailId' => (string) $e->id, 'subject' => $e->subject, 'body' => (string) $e->body,
                'at' => $at, 'status' => $e->status, 'scheduledFor' => $e->scheduled_for?->copy()->setTimezone('Asia/Manila')->format('Y-m-d\TH:i'),
            ];
        }
        foreach ($replies as $r) {
            $threads[$r->thread_key]['items'][] = [
                'id' => "in-{$r->id}", 'direction' => 'in', 'replyId' => (string) $r->id, 'subject' => $r->subject ?? '', 'body' => $r->body,
                'fullBody' => $r->full_body, 'attachments' => $r->attachment_names ?: [], 'at' => $r->received_at->toIso8601String(), 'read' => $r->read_at !== null,
                'fromName' => $r->from_name ?: $r->from_email, 'fromEmail' => $r->from_email,
            ];
        }
        $out = [];
        foreach ($threads as $key => $t) {
            usort($t['items'], fn ($a, $b) => strcmp($a['at'], $b['at']));
            $lastIn = collect($t['items'])->where('direction', 'in')->last();
            $out[] = [
                'key' => (string) $key,
                'subject' => preg_replace('/^((re|fwd?):\s*)+/i', '', $t['items'][0]['subject'] ?? '') ?: '(no subject)',
                'lastAt' => end($t['items'])['at'],
                'unread' => collect($t['items'])->where('direction', 'in')->where('read', false)->count(),
                'replyToId' => $lastIn['replyId'] ?? null, // the client's latest message (what "Reply" answers)
                'items' => array_map(fn ($i) => array_filter($i, fn ($v) => $v !== null), $t['items']),
            ];
        }
        usort($out, fn ($a, $b) => strcmp($b['lastAt'], $a['lastAt']));

        return $out;
    }

    // ------------------------------------------------------------------ attachments

    /**
     * One attachment of a client's message, read from the mailbox when the advisor opens it (read-only; nothing is
     * stored). Throws when the email is no longer in the mailbox.
     *
     * @return array{name: string, type: string, bytes: string}
     */
    public function attachment(EmailReply $r, int $index, ?ImapReader $imap = null): array
    {
        $names = $r->attachment_names ?: [];
        if (! isset($names[$index])) {
            throw (new ModelNotFoundException)->setModel('Attachment');
        }
        $imap ??= app()->bound(ImapReader::class) ? app(ImapReader::class) : (self::mailboxConfigured() ? self::reader() : null);
        if (! $imap) {
            throw new BusinessRuleException('BR-EML-04', 'No email account is connected, so the file cannot be opened here. Open the email in Gmail.');
        }
        try {
            $box = $imap->open();
            $uid = $r->imap_uid && (int) $r->imap_uidvalidity === $box['uidvalidity'] ? (int) $r->imap_uid : null;
            $uid ??= str_starts_with($r->message_id, 'uid-') ? null : $imap->uidByMessageId($r->message_id);
            $files = $uid ? MimeMessage::files($imap->message($uid)) : [];
        } catch (BusinessRuleException $e) {
            throw $e;
        } catch (Throwable $e) {
            report($e);
            throw new BusinessRuleException('BR-EML-04', 'The mailbox could not be reached just now. Try again in a minute.', 503);
        } finally {
            $imap->close();
        }
        // The same message, matched by name (and position, for two files with the same name).
        $file = ($files[$index] ?? null);
        if (! $file || $file['name'] !== $names[$index]) {
            $file = collect($files)->firstWhere('name', $names[$index]);
        }
        if (! $file) {
            throw new BusinessRuleException('BR-EML-04', 'This email is no longer in your mailbox, so the file cannot be opened.', 404);
        }

        return $file;
    }

    /** Saves an attachment to the client's documents (same rules as an upload: PDF, JPG, PNG or DOCX up to 5 MB). */
    public function saveAttachment(EmailReply $r, int $index, string $category, ?ImapReader $imap = null): array
    {
        $client = $r->client;
        if (! $client) {
            throw new BusinessRuleException('BR-EML-04', 'This message is not from one of your clients, so there is no profile to save it to.');
        }
        $f = $this->attachment($r, $index, $imap);
        $mime = match (strtolower(pathinfo($f['name'], PATHINFO_EXTENSION))) {
            'pdf' => 'application/pdf',
            'jpg', 'jpeg' => 'image/jpeg',
            'png' => 'image/png',
            'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            default => $f['type'],
        };

        return (new ClientService($this->user))->addDocument($client, [
            'name' => $f['name'], 'sizeBytes' => strlen($f['bytes']), 'mimeType' => $mime, 'category' => $category,
            'content' => 'data:'.$mime.';base64,'.base64_encode($f['bytes']),
        ]);
    }

    // ------------------------------------------------------------------ answering

    /**
     * Answers a client's reply, in the same thread. mode "send": the advisor wrote it and pressed Send — that is the
     * approval (BR-SAFE-02), so it is approved and sent now. mode "draft": saved for approval like any email
     * (optionally with a send-at date and time).
     */
    public function reply(EmailReply $r, array $in, EmailService $email): EmailMessage
    {
        $e = new Errors;
        $body = trim((string) ($in['body'] ?? ''));
        if ($body === '') {
            $e->add('body', 'Write your reply first.');
        } elseif (mb_strlen($body) > 5000) {
            $e->add('body', 'Keep the reply under 5,000 characters.');
        }
        $mode = $in['mode'] ?? 'send';
        if (! in_array($mode, ['send', 'draft'], true)) {
            $e->add('mode', 'Choose Send or Save as draft.');
        }
        $e->throwIfAny();
        $client = $r->client_id ? Client::ownedBy($this->user)->find($r->client_id) : null;
        if ($client?->archived_at) {
            throw new BusinessRuleException('BR-EML-03', 'This client is archived. Restore them before replying.');
        }
        $subject = trim((string) ($in['subject'] ?? '')) ?: 'Re: '.preg_replace('/^(re:\s*)+/i', '', (string) $r->subject);
        $d = new EmailMessage([
            'client_id' => $r->client_id,
            'to_email' => $r->from_email,
            'subject' => mb_substr($subject, 0, 150),
            'body' => $body,
            'kind' => 'general',
            'source' => 'manual',
            'status' => 'pending_approval',
            'in_reply_to' => $r->message_id,
            'references' => mb_substr(trim(($r->references ? $r->references.' ' : '').$r->message_id), -2000),
            'thread_key' => $r->thread_key,
        ]);
        $d->user_id = $this->user->id;
        $d->save();
        $this->markRead($r);
        if ($mode === 'send') {
            $email->approve($d, null);
            $email->send($d->fresh(['client']));
        } elseif (! empty($in['scheduledFor'])) {
            $email->approve($d, (string) $in['scheduledFor']);
        }

        return $d->fresh(['client']);
    }

    /** Runs the check for every active advisor (the scheduled job). */
    public static function fetchForAll(): array
    {
        $out = [];
        foreach (User::query()->where('is_active', true)->get() as $u) {
            $out[$u->email] = (new self($u))->fetch();
        }

        return $out;
    }

    public static function lastCheck(User $u): array
    {
        $s = $u->settingsOrDefault();

        return array_filter([
            'configured' => self::mailboxConfigured(),
            'checkedAt' => $s->imap_checked_at?->toIso8601String(),
            'error' => $s->imap_error,
            'started' => $s->imap_last_uid !== null,
        ], fn ($v) => $v !== null);
    }
}
