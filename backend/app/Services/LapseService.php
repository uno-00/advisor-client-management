<?php

namespace App\Services;

use App\Models\Installment;
use App\Models\LapseFollowUp;
use App\Models\User;
use App\Support\Errors;
use App\Support\Manila;
use App\Support\Premiums;
use Illuminate\Database\Eloquent\ModelNotFoundException;

/**
 * Anticipated lapses (port of src/services/adapters/mock/lapses.ts). Flag-only (BR-SAFE-01): nothing here ever changes
 * a policy's status. A policy appears once an installment is unpaid for the configured days (default 5, BR-LAP-02) and
 * becomes "critical" within 7 days of the end of the 31-day grace period.
 */
final class LapseService
{
    public const GRACE_DAYS = 31;

    public const CRITICAL_AT_DAYS = self::GRACE_DAYS - 7;

    public const CHANNELS = ['call', 'sms', 'email', 'visit'];

    public function __construct(private readonly User $user) {}

    public static function presentFollowUp(LapseFollowUp $f, Installment $i): array
    {
        return array_filter([
            'id' => (string) $f->id, 'installmentId' => (string) $f->installment_id, 'policyId' => (string) $i->policy_id,
            'clientId' => (string) $i->policy->client_id, 'at' => $f->created_at?->toIso8601String(), 'channel' => $f->channel,
            'note' => $f->note, 'promisedDate' => $f->promised_date?->toDateString(),
        ], fn ($v) => $v !== null);
    }

    public function rows(array $p = []): array
    {
        $d = new AdvisorData($this->user);
        $threshold = $d->lapseThreshold();
        $today = Manila::today();
        $byPolicy = $d->liveInstallments()->filter(fn ($i) => Premiums::isOverdue($i, $today) && Premiums::daysOverdue($i, $today) >= $threshold)->groupBy('policy_id');
        if ($byPolicy->isEmpty()) {
            return [];
        }
        $instIds = $d->installments->whereIn('policy_id', $byPolicy->keys())->pluck('id');
        $followUps = LapseFollowUp::query()->whereIn('installment_id', $instIds)->orderByDesc('created_at')->orderByDesc('id')->get();
        $instById = $d->installments->keyBy('id');
        $drafts = $d->pendingDrafts()->whereNotNull('related_installment_id')->keyBy('related_installment_id');

        $rows = $byPolicy->map(function ($insts, $policyId) use ($today, $followUps, $instById, $drafts) {
            $oldest = $insts->sortBy(fn ($i) => $i->due_date->toDateString())->first();
            $policy = $oldest->policy;
            $owner = $policy->client;
            $last = $followUps->first(fn ($f) => $instById->get($f->installment_id)?->policy_id === $policyId);
            $days = Premiums::daysOverdue($oldest, $today);

            return array_filter([
                'policyId' => (string) $policyId, 'policyNumber' => $policy->policy_number, 'productName' => $policy->product_name,
                'ownerId' => (string) $owner->id, 'ownerName' => ClientService::fullName($owner), 'ownerPhone' => $owner->phone ?? '',
                'installmentId' => (string) $oldest->id, 'dueDate' => $oldest->due_date->toDateString(), 'daysOverdue' => $days,
                'balanceCents' => (int) $insts->sum(fn ($i) => Premiums::balance($i)), 'overdueCount' => $insts->count(),
                'risk' => $days >= self::CRITICAL_AT_DAYS ? 'critical' : 'anticipated',
                'lastFollowUp' => $last ? self::presentFollowUp($last, $instById->get($last->installment_id)) : null,
                'promisedDate' => $last?->promised_date && $last->promised_date->toDateString() >= $today ? $last->promised_date->toDateString() : null,
                'pendingDraftId' => ($dr = $drafts->get($oldest->id)) ? (string) $dr->id : null,
            ], fn ($v) => $v !== null);
        })->values()->all();

        $risk = $p['risk'] ?? 'all';
        $q = mb_strtolower(trim((string) ($p['q'] ?? '')));
        $rows = array_values(array_filter($rows, fn ($r) => (! $risk || $risk === 'all' || $r['risk'] === $risk) && ($q === '' || str_contains(mb_strtolower("{$r['policyNumber']} {$r['ownerName']}"), $q))));
        usort($rows, fn ($a, $b) => ($b['daysOverdue'] <=> $a['daysOverdue']) ?: strcmp($a['policyNumber'], $b['policyNumber']));

        return $rows;
    }

    private function findInstallment(string $id): Installment
    {
        return Installment::query()->whereKey($id)->whereHas('policy', fn ($q) => $q->where('user_id', $this->user->id))->with('policy.client')->first()
            ?? throw (new ModelNotFoundException)->setModel(Installment::class);
    }

    public function followUps(string $installmentId): array
    {
        $inst = $this->findInstallment($installmentId);
        $insts = Installment::query()->where('policy_id', $inst->policy_id)->get()->each(fn ($i) => $i->setRelation('policy', $inst->policy))->keyBy('id');

        return LapseFollowUp::query()->whereIn('installment_id', $insts->keys())->orderByDesc('created_at')->orderByDesc('id')->get()
            ->map(fn ($f) => self::presentFollowUp($f, $insts->get($f->installment_id)))->all();
    }

    public function addFollowUp(string $installmentId, array $in): array
    {
        $inst = $this->findInstallment($installmentId);
        $e = new Errors;
        $note = trim((string) ($in['note'] ?? ''));
        if (mb_strlen($note) < 3) {
            $e->add('note', 'Write a short note (at least 3 characters).');
        } elseif (mb_strlen($note) > 500) {
            $e->add('note', 'Notes are limited to 500 characters.');
        }
        if (! in_array($in['channel'] ?? '', self::CHANNELS, true)) {
            $e->add('channel', 'Choose how you followed up.');
        }
        $promised = $in['promisedDate'] ?? null;
        if ($promised) {
            if (! Manila::isValidDate($promised)) {
                $e->add('promisedDate', 'Enter a valid date.');
            } elseif (Manila::daysFromToday($promised) < 0) {
                $e->add('promisedDate', 'The promised date cannot be in the past.');
            } elseif (Manila::daysFromToday($promised) > 60) {
                $e->add('promisedDate', 'The promised date is more than 60 days away.');
            }
        }
        $e->throwIfAny();
        $f = $inst->followUps()->create(['user_id' => $this->user->id, 'channel' => $in['channel'], 'note' => $note, 'promised_date' => $promised ?: null]);
        $client = $inst->policy->client;
        $client->update(['last_contacted_at' => Manila::today()]);
        ActivityFeed::push($this->user, 'client', "Premium follow-up ({$in['channel']}) with ".ClientService::fullName($client), $client->id);

        return self::presentFollowUp($f->fresh(), $inst);
    }
}
