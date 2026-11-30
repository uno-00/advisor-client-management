<?php

namespace App\Services;

use App\Models\Client;
use App\Models\EmailMessage;
use App\Models\User;
use App\Support\Errors;
use App\Support\Manila;
use Illuminate\Database\Eloquent\ModelNotFoundException;

/**
 * Greetings: birthdays and policy anniversaries (port of src/services/adapters/mock/celebrations.ts). Greetings are only
 * prepared as drafts awaiting approval (BR-SAFE-02), once per person and occasion (BR-DUP). The first anniversary is one
 * year after issue (BR-POL-06).
 */
final class CelebrationService
{
    public function __construct(private readonly User $user, private readonly EmailService $email) {}

    private function allRows(): array
    {
        $d = new AdvisorData($this->user);
        $drafts = EmailMessage::ownedBy($this->user)->whereNotNull('related_key')->whereNotIn('status', ['cancelled', 'rejected'])->get()->keyBy('related_key');
        $rows = [];
        foreach ($d->clients as $c) {
            if ($c->archived_at || $c->status === 'inactive' || ! $c->birth_date) {
                continue;
            }
            $occ = Manila::nextOccurrence($c->birth_date->toDateString());
            $key = "birthday:{$c->id}:{$occ['date']}";
            $dr = $drafts->get($key);
            $rows[] = array_filter(['key' => $key, 'kind' => 'birthday', 'date' => $occ['date'], 'daysUntil' => Manila::daysFromToday($occ['date']), 'clientId' => (string) $c->id, 'clientName' => ClientService::fullName($c), 'email' => $c->email ?? '', 'years' => $occ['count'], 'draftId' => $dr ? (string) $dr->id : null, 'draftStatus' => $dr?->status], fn ($v) => $v !== null);
        }
        foreach ($d->policies as $p) {
            $c = $p->client;
            if (! $p->isActive() || ! $c || $c->archived_at) {
                continue;
            }
            $occ = Manila::nextOccurrence($p->issue_date->toDateString());
            if ($occ['count'] < 1) {
                continue;
            }
            $key = "anniversary:{$p->id}:{$occ['date']}";
            $dr = $drafts->get($key);
            $rows[] = array_filter(['key' => $key, 'kind' => 'anniversary', 'date' => $occ['date'], 'daysUntil' => Manila::daysFromToday($occ['date']), 'clientId' => (string) $c->id, 'clientName' => ClientService::fullName($c), 'email' => $c->email ?? '', 'policyId' => (string) $p->id, 'policyNumber' => $p->policy_number, 'productName' => $p->product_name, 'years' => $occ['count'], 'draftId' => $dr ? (string) $dr->id : null, 'draftStatus' => $dr?->status], fn ($v) => $v !== null);
        }
        usort($rows, fn ($a, $b) => strcmp($a['date'], $b['date']) ?: strcmp($a['clientName'], $b['clientName']));

        return $rows;
    }

    public function list(array $p): array
    {
        $type = $p['type'] ?? 'all';
        $month = (int) ($p['month'] ?? 0);
        $within = isset($p['withinDays']) ? (int) $p['withinDays'] : 30;
        $q = mb_strtolower(trim((string) ($p['q'] ?? '')));

        return array_values(array_filter($this->allRows(), fn ($r) => (! $type || $type === 'all' || $r['kind'] === $type)
            && ($month ? (int) substr($r['date'], 5, 2) === $month : $r['daysUntil'] <= $within)
            && ($q === '' || str_contains(mb_strtolower($r['clientName'].' '.($r['policyNumber'] ?? '')), $q))));
    }

    public function prepareGreeting(string $key): EmailMessage
    {
        $row = collect($this->allRows())->firstWhere('key', $key) ?? throw (new ModelNotFoundException)->setModel('Birthday or anniversary');
        $existing = EmailMessage::ownedBy($this->user)->with('client')->where('related_key', $key)->whereNotIn('status', ['cancelled', 'rejected'])->first();
        if ($existing) {
            return $existing; // idempotent: one greeting per person per occasion
        }
        $client = Client::ownedBy($this->user)->findOrFail($row['clientId']);
        if (! $client->email) {
            Errors::fail('email', "{$row['clientName']} has no email address. Add one to the client profile first.");
        }
        $tpl = $this->email->templateFor($row['kind']);
        $vars = ['first_name' => $client->first_name, 'policy_number' => $row['policyNumber'] ?? '', 'advisor_name' => $this->user->name];
        $d = new EmailMessage(['client_id' => $client->id, 'to_email' => $client->email, 'subject' => mb_substr(EmailService::render($tpl->subject, $vars), 0, 150), 'body' => EmailService::render($tpl->body, $vars), 'status' => 'pending_approval', 'source' => 'manual', 'kind' => $row['kind'], 'template_id' => $tpl->id, 'related_key' => $key]);
        $d->user_id = $this->user->id;
        $d->save();
        $d->setRelation('client', $client);
        ActivityFeed::push($this->user, 'email', ($row['kind'] === 'birthday' ? 'Birthday' : 'Anniversary')." greeting drafted for {$row['clientName']} — awaiting your approval", $client->id);

        return $d;
    }
}
