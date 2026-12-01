<?php

namespace App\Services;

use App\Exceptions\BusinessRuleException;
use App\Mail\AdvisorEmail;
use App\Models\Client;
use App\Models\ClientUpdate;
use App\Models\User;
use App\Support\Errors;
use App\Support\Uploads;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;

/**
 * Client updates (port of src/services/adapters/mock/clientUpdates.ts): one message + optional picture to many clients,
 * e.g. a fund value update or a holiday greeting. Sending needs explicit confirmation (BR-SAFE-02).
 * Phase 2: the picture is stored privately (storage/app/private) and served only to its owner; "send" records the
 * update as sent but no email is delivered yet (email delivery is a later phase).
 */
final class ClientUpdateService
{
    public const MAX_RECIPIENTS = 1000;

    private const IMAGE_TYPES = ['image/jpeg' => 'jpg', 'image/png' => 'png'];

    private const ALLOWED_VARS = ['first_name', 'advisor_name'];

    public function __construct(private readonly User $user, private readonly AuditLogger $audit) {}

    public static function imageUrl(ClientUpdate $u): string
    {
        return "/api/v1/client-updates/{$u->id}/image?v=".$u->updated_at?->timestamp;
    }

    public function present(ClientUpdate $u): array
    {
        return array_filter([
            'id' => (string) $u->id,
            'subject' => $u->subject,
            'body' => $u->body,
            'image' => $u->image_path ? ['name' => $u->image_name, 'sizeBytes' => $u->image_size, 'mimeType' => $u->image_mime, 'url' => self::imageUrl($u)] : null,
            'recipientIds' => $u->recipients->pluck('id')->map(fn ($id) => (string) $id)->values()->all(),
            'status' => $u->status,
            'createdAt' => $u->created_at->toIso8601String(),
            'sentAt' => $u->sent_at?->toIso8601String(),
        ], fn ($v) => $v !== null);
    }

    public function find(string $id): ClientUpdate
    {
        return ClientUpdate::ownedBy($this->user)->with('recipients')->find($id) ?? throw (new ModelNotFoundException)->setModel('Update');
    }

    public function list(): array
    {
        $rows = ClientUpdate::ownedBy($this->user)->with('recipients')->get()->map(fn ($u) => $this->present($u))->values()->all();
        usort($rows, fn ($a, $b) => strcmp($b['sentAt'] ?? $b['createdAt'], $a['sentAt'] ?? $a['createdAt']) ?: ((int) $b['id'] <=> (int) $a['id']));

        return $rows;
    }

    /** @return array{0: array<int, int>, 1: ?array{bytes: string, mime: string, name: string, size: int}} */
    private function validate(array $in, bool $forSending, ?ClientUpdate $existing = null): array
    {
        $e = new Errors;
        $subject = trim((string) ($in['subject'] ?? ''));
        $body = trim((string) ($in['body'] ?? ''));
        if ($subject === '') {
            $e->add('subject', 'Enter a subject.');
        } elseif (mb_strlen($subject) > 150) {
            $e->add('subject', 'Keep the subject under 150 characters.');
        }
        if ($body === '') {
            $e->add('body', 'Write the message.');
        } elseif (mb_strlen($body) > 5000) {
            $e->add('body', 'Keep the message under 5,000 characters.');
        } else {
            $text = "{$subject}\n{$body}";
            $unknown = EmailService::unknownPlaceholders($text);
            preg_match_all('/{{\s*([a-z_]+)\s*}}/', $text, $m);
            $notAllowed = array_values(array_unique(array_diff($m[1], self::ALLOWED_VARS, $unknown)));
            if ($unknown) {
                $e->add('body', 'Unknown placeholder: '.implode(', ', array_map(fn ($u) => '{{'.$u.'}}', $unknown)).'.');
            } elseif ($notAllowed) {
                $e->add('body', 'Only {{first_name}} and {{advisor_name}} can be used in an update to many clients (not '.implode(', ', array_map(fn ($u) => '{{'.$u.'}}', $notAllowed)).').');
            }
        }

        $image = null;
        $img = $in['image'] ?? null;
        if (is_array($img)) {
            $mime = (string) ($img['mimeType'] ?? '');
            $url = (string) ($img['url'] ?? '');
            $keep = $existing && $existing->image_path && str_starts_with($url, "/api/v1/client-updates/{$existing->id}/image");
            if (! $keep) {
                $err = Uploads::check((string) ($img['name'] ?? ''), (int) ($img['sizeBytes'] ?? 0), $mime);
                if (! isset(self::IMAGE_TYPES[$mime])) {
                    $e->add('image', 'Use a JPG or PNG picture.');
                } elseif ($err) {
                    $e->add('image', $err);
                } elseif (! preg_match('#^data:image/(jpeg|png);base64,(.+)$#s', $url, $mm) || ($bytes = base64_decode($mm[2], true)) === false) {
                    $e->add('image', 'The picture could not be read. Choose it again.');
                } elseif (strlen($bytes) > Uploads::MAX_BYTES) {
                    $e->add('image', 'The picture is larger than 5 MB.');
                } elseif (! $this->isRealImage($bytes, $mime)) {
                    $e->add('image', 'The file content type does not match its extension.');
                } else {
                    $image = ['bytes' => $bytes, 'mime' => $mime, 'name' => mb_substr((string) $img['name'], 0, 160), 'size' => strlen($bytes)];
                }
            } else {
                $image = ['keep' => true];
            }
        }

        $ids = array_values(array_unique(array_map('intval', (array) ($in['recipientIds'] ?? []))));
        if (count($ids) > self::MAX_RECIPIENTS) {
            $e->add('recipientIds', 'Choose at most '.self::MAX_RECIPIENTS.' recipients.');
        } elseif ($forSending && ! $ids) {
            $e->add('recipientIds', 'Choose at least one client.');
        } elseif ($ids) {
            $ok = Client::ownedBy($this->user)->whereIn('id', $ids)->whereNull('archived_at')->whereNotNull('email')->where('email', '!=', '')->pluck('id')->all();
            $bad = count($ids) - count($ok);
            if ($bad > 0) {
                $e->add('recipientIds', "{$bad} selected ".($bad === 1 ? 'person has' : 'people have').' no email address or '.($bad === 1 ? 'is' : 'are').' archived. Remove them first.');
            }
        }
        $e->throwIfAny();

        return [$ids, $image];
    }

    /** Checks the bytes really are a JPG/PNG (magic numbers), not just a renamed file. */
    private function isRealImage(string $bytes, string $mime): bool
    {
        return $mime === 'image/png' ? str_starts_with($bytes, "\x89PNG\r\n\x1a\n") : str_starts_with($bytes, "\xFF\xD8\xFF");
    }

    public function save(array $in): ClientUpdate
    {
        $u = ! empty($in['id']) ? $this->find((string) $in['id']) : null;
        if ($u && $u->status !== 'draft') {
            throw new BusinessRuleException('BR-EML-01', 'A sent update can no longer be changed.');
        }
        [$ids, $image] = $this->validate($in, false, $u);
        $u ??= new ClientUpdate(['status' => 'draft']);
        $u->fill(['subject' => trim($in['subject']), 'body' => trim($in['body'])]);
        $u->user_id = $this->user->id;
        $u->save();

        if ($image === null && $u->image_path) {
            Storage::disk('local')->delete($u->image_path);
            $u->fill(['image_path' => null, 'image_name' => null, 'image_mime' => null, 'image_size' => null]);
        } elseif ($image && empty($image['keep'])) {
            if ($u->image_path) {
                Storage::disk('local')->delete($u->image_path);
            }
            $path = "client-updates/{$this->user->id}/{$u->id}-".bin2hex(random_bytes(8)).'.'.self::IMAGE_TYPES[$image['mime']];
            Storage::disk('local')->put($path, $image['bytes']);
            $u->fill(['image_path' => $path, 'image_name' => $image['name'], 'image_mime' => $image['mime'], 'image_size' => $image['size']]);
        }
        $u->save();
        $u->recipients()->sync($ids);

        return $u->load('recipients');
    }

    public function send(ClientUpdate $u, bool $confirmed): ClientUpdate
    {
        if ($u->status !== 'draft') {
            throw new BusinessRuleException('BR-EML-01', 'This update was already sent.');
        }
        if (! $confirmed) {
            throw new BusinessRuleException('BR-SAFE-02', 'Confirm before sending an update to your clients.');
        }
        $this->validate(['subject' => $u->subject, 'body' => $u->body, 'recipientIds' => $u->recipients->pluck('id')->all(), 'image' => $u->image_path ? ['url' => self::imageUrl($u)] : null], true, $u);
        // One email per client, personalised ({{first_name}}, {{advisor_name}}), with the picture attached.
        $image = $u->image_path ? ['path' => $u->image_path, 'name' => (string) $u->image_name, 'mime' => (string) $u->image_mime] : null;
        $sent = 0;
        $failed = [];
        foreach ($u->recipients as $client) {
            if (! $client->email || ! filter_var($client->email, FILTER_VALIDATE_EMAIL)) {
                $failed[] = ClientService::fullName($client).' (no email address)';

                continue;
            }
            $vars = ['first_name' => $client->first_name, 'advisor_name' => $this->user->name];
            $fill = fn (string $t) => preg_replace_callback('/{{\s*([a-z_]+)\s*}}/', fn ($m) => $vars[$m[1]] ?? $m[0], $t);
            try {
                Mail::to($client->email)->send(new AdvisorEmail($this->user, $fill($u->subject), $fill($u->body), $image));
                $u->recipients()->updateExistingPivot($client->id, ['sent_at' => now()]);
                $sent++;
            } catch (\Throwable $e) {
                report($e);
                $failed[] = ClientService::fullName($client);
            }
        }
        if ($sent === 0) {
            throw new BusinessRuleException('BR-EML-02', 'The update could not be sent to anyone'.($failed ? ': '.implode(', ', $failed) : '').'. Check the email settings and try again.', 502, ['failed' => $failed], 'email_failed');
        }
        $u->update(['status' => 'sent', 'sent_at' => now()]);
        ActivityFeed::push($this->user, 'email', "Update “{$u->subject}” sent to {$sent} ".($sent === 1 ? 'client' : 'clients').($failed ? ' (not sent to: '.implode(', ', $failed).')' : ''));
        $this->audit->log(AdvisorEmail::deliveryConfigured() ? 'Sent client update' : 'Sent client update (recorded only — no email service is set up)', "{$u->subject} · {$sent} recipients", $this->user);

        return $u;
    }

    public function remove(ClientUpdate $u): void
    {
        if ($u->status !== 'draft') {
            throw new BusinessRuleException('BR-EML-01', 'Sent updates are kept as history and cannot be deleted.');
        }
        if ($u->image_path) {
            Storage::disk('local')->delete($u->image_path);
        }
        $u->recipients()->detach();
        $u->delete();
    }
}
