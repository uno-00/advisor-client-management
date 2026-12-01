<?php

namespace App\Services;

use App\Models\Client;
use App\Models\EmailReply;
use App\Support\Manila;
use App\Support\Premiums;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * The bell menu (port of buildNotifications in the React mock store). Notifications are derived from the advisor's
 * data each time; only their read/dismissed state is kept, in Laravel's `notifications` table, keyed by a stable
 * key (e.g. overdue installment id) so a dismissed alert does not come back until the situation changes.
 */
final class NotificationService
{
    public function __construct(private readonly AdvisorData $d) {}

    private function base()
    {
        return DB::table('notifications')->where('notifiable_type', $this->d->user->getMorphClass())->where('notifiable_id', $this->d->user->id);
    }

    /** @return array<int, array{key: string, kind: string, title: string, description: string, href: string}> */
    private function derive(): array
    {
        $today = Manila::today();
        $out = [];
        $worst = $this->d->liveInstallments()->filter(fn ($i) => Premiums::isOverdue($i, $today))->sortByDesc(fn ($i) => Premiums::daysOverdue($i, $today))->first();
        if ($worst) {
            $days = Premiums::daysOverdue($worst, $today);
            $out[] = ['key' => "overdue:{$worst->id}", 'kind' => 'lapse', 'title' => 'Premium overdue', 'description' => ClientService::fullName($worst->policy->client)." — {$worst->policy->policy_number} is {$days} days past due (".PaymentService::peso(Premiums::balance($worst)).').', 'href' => '/lapses'];
        }
        $next = $this->d->clients->filter(fn (Client $c) => $c->status !== 'inactive' && ! $c->archived_at && $c->birth_date)
            ->map(fn (Client $c) => ['c' => $c, 'occ' => Manila::nextOccurrence($c->birth_date->toDateString(), $today)])
            ->sortBy(fn ($x) => $x['occ']['date'])->first();
        if ($next) {
            $n = Manila::daysFromToday($next['occ']['date']);
            $out[] = ['key' => "birthday:{$next['c']->id}:{$next['occ']['date']}", 'kind' => 'birthday', 'title' => $n === 0 ? 'Birthday today' : ($n === 1 ? 'Birthday tomorrow' : "Birthday in {$n} days"), 'description' => ClientService::fullName($next['c'])." turns {$next['occ']['count']}. Prepare a greeting for your approval.", 'href' => '/birthdays'];
        }
        $overdueTasks = $this->d->tasks()->filter(fn ($t) => $t->status === 'Pending' && $t->due_date->toDateString() < $today)->count();
        if ($overdueTasks) {
            $out[] = ['key' => "tasks:{$today}:{$overdueTasks}", 'kind' => 'task', 'title' => "{$overdueTasks} overdue ".($overdueTasks === 1 ? 'task' : 'tasks'), 'description' => 'Review your overdue follow-ups.', 'href' => '/tasks'];
        }
        $unverified = $this->d->installments->filter(fn ($i) => $i->payments->contains(fn ($p) => ! $p->verified_at))->count();
        if ($unverified) {
            $out[] = ['key' => "verify:{$unverified}", 'kind' => 'payment', 'title' => "{$unverified} ".($unverified === 1 ? 'payment needs' : 'payments need').' verification', 'description' => 'Check receipts and confirm the payments.', 'href' => '/payments'];
        }

        // New replies from clients (to emails sent from AdvisorDesk), newest five.
        foreach (EmailReply::ownedBy($this->d->user)->with('client')->whereNull('read_at')->orderByDesc('received_at')->limit(5)->get() as $r) {
            $who = $r->client ? ClientService::fullName($r->client) : $r->from_email;
            $out[] = ['key' => "reply:{$r->id}", 'kind' => 'system', 'title' => ($r->email_message_id ? 'New reply from ' : 'New message from ').$who, 'description' => $r->subject ?: '(no subject)', 'href' => '/messages?thread='.rawurlencode($r->thread_key)];
        }

        return $out;
    }

    public function list(): array
    {
        $result = [];
        foreach ($this->derive() as $n) {
            $type = 'derived:'.$n['key'];
            $row = $this->base()->where('type', $type)->first();
            if (! $row) {
                $id = (string) Str::uuid();
                DB::table('notifications')->insert(['id' => $id, 'type' => $type, 'notifiable_type' => $this->d->user->getMorphClass(), 'notifiable_id' => $this->d->user->id, 'data' => json_encode(['dismissed' => false]), 'read_at' => null, 'created_at' => now(), 'updated_at' => now()]);
                $row = $this->base()->where('id', $id)->first();
            }
            if (json_decode((string) $row->data, true)['dismissed'] ?? false) {
                continue;
            }
            $result[] = ['id' => $row->id, 'title' => $n['title'], 'description' => $n['description'], 'timestamp' => Carbon::parse($row->created_at)->toIso8601String(), 'read' => $row->read_at !== null, 'kind' => $n['kind'], 'href' => $n['href']];
        }

        return $result;
    }

    public function markRead(string $id): void
    {
        $this->base()->where('id', $id)->whereNull('read_at')->update(['read_at' => now(), 'updated_at' => now()]);
    }

    public function markAllRead(): void
    {
        $this->base()->whereNull('read_at')->update(['read_at' => now(), 'updated_at' => now()]);
    }

    public function dismiss(string $id): void
    {
        $this->base()->where('id', $id)->update(['data' => json_encode(['dismissed' => true]), 'read_at' => now(), 'updated_at' => now()]);
    }
}
