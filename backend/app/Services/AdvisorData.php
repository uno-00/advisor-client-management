<?php

namespace App\Services;

use App\Models\Activity;
use App\Models\Appointment;
use App\Models\Client;
use App\Models\EmailMessage;
use App\Models\Installment;
use App\Models\Opportunity;
use App\Models\Policy;
use App\Models\Task;
use App\Models\User;
use Illuminate\Support\Collection;

/**
 * One advisor's data set, loaded once per request for the computed views (dashboard, lapses, celebrations, reports).
 * Mirrors the React mock's in-memory state so the PHP derivations are line-for-line ports of selectors.ts.
 * Every query is scoped to the advisor.
 */
final class AdvisorData
{
    /** @var Collection<int, Client> */
    public Collection $clients;

    /** @var Collection<int, Policy> */
    public Collection $policies;

    /** @var Collection<int, Installment> */
    public Collection $installments;

    private array $cache = [];

    public function __construct(public readonly User $user)
    {
        PolicyService::topUpSchedules($user); // keep the rolling premium schedule current
        $this->clients = Client::ownedBy($user)->get()->keyBy('id');
        $this->policies = Policy::ownedBy($user)->with(['installments.payments'])->get()->keyBy('id');
        $this->policies->each(fn (Policy $p) => $p->setRelation('client', $this->clients->get($p->client_id)));
        $this->installments = $this->policies->flatMap(function (Policy $p) {
            return $p->installments->each(fn (Installment $i) => $i->setRelation('policy', $p));
        })->values();
    }

    /** @return Collection<int, Task> */
    public function tasks(): Collection
    {
        return $this->cache['tasks'] ??= Task::ownedBy($this->user)->get()
            ->each(fn (Task $t) => $t->setRelation('client', $t->client_id ? $this->clients->get($t->client_id) : null));
    }

    /** @return Collection<int, Appointment> */
    public function appointments(): Collection
    {
        return $this->cache['appointments'] ??= Appointment::ownedBy($this->user)->get()
            ->each(fn (Appointment $a) => $a->setRelation('client', $a->client_id ? $this->clients->get($a->client_id) : null));
    }

    /** @return Collection<int, Opportunity> */
    public function opportunities(): Collection
    {
        return $this->cache['opportunities'] ??= Opportunity::ownedBy($this->user)->get();
    }

    /** @return Collection<int, EmailMessage> pending-approval drafts */
    public function pendingDrafts(): Collection
    {
        return $this->cache['drafts'] ??= EmailMessage::ownedBy($this->user)->where('status', 'pending_approval')->get();
    }

    /** @return Collection<int, Activity> */
    public function recentActivities(int $limit = 8): Collection
    {
        return Activity::ownedBy($this->user)->orderByDesc('created_at')->orderByDesc('id')->limit($limit)->get();
    }

    /** Installments of active policies (lapsed/cancelled policies are not collected). @return Collection<int, Installment> */
    public function liveInstallments(): Collection
    {
        return $this->cache['live'] ??= $this->installments->filter(fn (Installment $i) => $i->policy->isActive())->values();
    }

    /** Installments still to be collected: active policies that still owe premiums (not fully paid, waived or single pay). @return Collection<int, Installment> */
    public function dueInstallments(): Collection
    {
        return $this->cache['due'] ??= $this->liveInstallments()->filter(fn (Installment $i) => $i->policy->owesPremiums())->values();
    }

    public function clientSince(Client $c): string
    {
        return $c->client_since?->toDateString() ?? $c->created_at->toDateString();
    }

    /** Client records: active, orphaned or inactive (prospects and archived excluded). */
    public static function isClientRecord(Client $c): bool
    {
        return $c->archived_at === null && in_array($c->status, ['active', 'orphaned', 'inactive'], true);
    }

    public function monthlyTarget(): int
    {
        return $this->cache['target'] ??= (int) $this->user->settingsOrDefault()->monthly_ape_target_cents;
    }

    public function lapseThreshold(): int
    {
        return $this->cache['lapse'] ??= (int) $this->user->settingsOrDefault()->lapse_threshold_days;
    }
}
