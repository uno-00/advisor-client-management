<?php

namespace App\Services;

use App\Models\AfterSale;
use App\Models\Client;
use App\Models\Policy;
use App\Models\User;
use App\Support\Errors;
use App\Support\Manila;
use Illuminate\Database\Eloquent\ModelNotFoundException;

/**
 * After Sales (port of src/services/adapters/mock/servicing.ts). Policy Delivery is part of it (type "policy_delivery");
 * each follow-up moves through a Status Stage instead of having a due date. Policy reviews are appointments now
 * (Appointments/Meetings/Consultation, see TaskService).
 */
final class ServicingService
{
    public const AFTER_SALES_TYPES = ['welcome_call', 'thank_you', 'check_in', 'policy_delivery', 'customer_info_update', 'claim_assistance'];

    public const STAGES = ['initial_email', 'outstanding_requirement', 'pending', 'completed'];

    public function __construct(private readonly User $user) {}

    /**
     * Policy Delivery: a follow-up is opened for every policy once it is in force (stage "Initial Email"), unless the
     * policy already has one. `$delivered`: the policy was delivered long ago (Import PDF), so it starts as completed.
     */
    public static function ensureDelivery(Policy $p, bool $delivered = false): void
    {
        if (! $p->isActive() || AfterSale::query()->where('policy_id', $p->id)->where('type', 'policy_delivery')->exists()) {
            return;
        }
        $a = new AfterSale([
            'client_id' => $p->client_id, 'policy_id' => $p->id, 'type' => 'policy_delivery',
            'stage' => $delivered ? 'completed' : 'initial_email', 'status' => $delivered ? 'done' : 'open',
            'completed_date' => $delivered ? Manila::today() : null,
            'notes' => $delivered ? 'Already delivered (imported from the Policy Information Report).' : null,
        ]);
        $a->user_id = $p->user_id;
        $a->save();
    }

    /** Import PDF: the advisor says the policy was delivered long ago, so its open delivery follow-up is completed. */
    public static function markDeliveredOnImport(Policy $p): void
    {
        $open = AfterSale::query()->where('policy_id', $p->id)->where('type', 'policy_delivery')->where('stage', 'initial_email')->get();
        if ($open->isEmpty()) {
            self::ensureDelivery($p, true);

            return;
        }
        $open->each(fn (AfterSale $a) => $a->update(['stage' => 'completed', 'status' => 'done', 'completed_date' => Manila::today(), 'notes' => $a->notes ?? 'Already delivered (imported from the Policy Information Report).']));
    }

    private static function clean(array $row): array
    {
        return array_filter($row, fn ($v) => $v !== null);
    }

    private function afterRow(AfterSale $a): array
    {
        return self::clean([
            'id' => (string) $a->id, 'clientId' => (string) $a->client_id, 'policyId' => $a->policy_id ? (string) $a->policy_id : null, 'type' => $a->type,
            'stage' => $a->stage, 'completedDate' => $a->completed_date?->toDateString(), 'notes' => $a->notes,
            'createdAt' => $a->created_at?->toIso8601String(), 'updatedAt' => $a->updated_at?->toIso8601String(),
            'clientName' => $a->client ? ClientService::fullName($a->client) : 'Unknown client', 'policyNumber' => $a->policy?->policy_number,
            'productName' => $a->policy?->product_name,
        ]);
    }

    /** `stage`: one stage, `open` (not completed yet) or `all`. Open ones first (oldest first), then completed (newest first). */
    public function afterSales(array $q): array
    {
        $stage = $q['stage'] ?? 'all';
        $text = mb_strtolower(trim((string) ($q['q'] ?? '')));
        $order = array_flip(self::STAGES);
        $rows = AfterSale::ownedBy($this->user)->with(['client', 'policy'])->get()->map(fn ($a) => $this->afterRow($a))
            ->filter(fn ($a) => $stage === 'all' || ($stage === 'open' ? $a['stage'] !== 'completed' : $a['stage'] === $stage))
            ->filter(fn ($a) => $text === '' || str_contains(mb_strtolower($a['clientName'].' '.($a['policyNumber'] ?? '').' '.($a['notes'] ?? '')), $text))
            ->values()->all();
        usort($rows, function ($a, $b) use ($order) {
            $ca = $a['stage'] === 'completed';
            $cb = $b['stage'] === 'completed';
            if ($ca !== $cb) {
                return $ca <=> $cb;
            }

            return $ca ? strcmp($b['updatedAt'] ?? '', $a['updatedAt'] ?? '') : (($order[$a['stage']] <=> $order[$b['stage']]) ?: strcmp($a['createdAt'] ?? '', $b['createdAt'] ?? ''));
        });

        return $rows;
    }

    private function findAfter(string $id): AfterSale
    {
        return AfterSale::ownedBy($this->user)->with('client')->find($id) ?? throw (new ModelNotFoundException)->setModel('After-sales record');
    }

    public function createAfterSale(array $in): string
    {
        $e = new Errors;
        $client = isset($in['clientId']) ? Client::ownedBy($this->user)->find($in['clientId']) : null;
        if (! $client || $client->archived_at) {
            $e->add('clientId', 'Choose the policy insured.');
        }
        $policyId = ($in['policyId'] ?? null) ?: null;
        if ($policyId && ! Policy::ownedBy($this->user)->whereKey($policyId)->where('client_id', $client?->id)->exists()) {
            $e->add('policyId', 'That policy does not belong to this client.');
        }
        if (! in_array($in['type'] ?? '', self::AFTER_SALES_TYPES, true)) {
            $e->add('type', 'Choose a type.');
        }
        $stage = (string) ($in['stage'] ?? 'initial_email');
        if (! in_array($stage, self::STAGES, true)) {
            $e->add('stage', 'Choose a status stage.');
        }
        if (mb_strlen((string) ($in['notes'] ?? '')) > 500) {
            $e->add('notes', 'Notes are limited to 500 characters.');
        }
        $e->throwIfAny();
        $done = $stage === 'completed';
        $a = new AfterSale(['client_id' => $client->id, 'policy_id' => $policyId, 'type' => $in['type'], 'stage' => $stage, 'status' => $done ? 'done' : 'open',
            'completed_date' => $done ? Manila::today() : null, 'notes' => trim((string) ($in['notes'] ?? '')) ?: null]);
        $a->user_id = $this->user->id;
        $a->save();
        ActivityFeed::push($this->user, 'client', 'After-sales follow-up added for '.ClientService::fullName($client), $client->id);

        return (string) $a->id;
    }

    /** Moves the follow-up to another stage; "completed" closes it (and counts as contact with the client). */
    public function setAfterSaleStage(string $id, array $in): void
    {
        $a = $this->findAfter($id);
        $stage = (string) ($in['stage'] ?? '');
        $e = new Errors;
        if (! in_array($stage, self::STAGES, true)) {
            $e->add('stage', 'Choose a status stage.');
        }
        $notes = array_key_exists('notes', $in) ? trim((string) $in['notes']) : null;
        if ($notes !== null && mb_strlen($notes) > 500) {
            $e->add('notes', 'Notes are limited to 500 characters.');
        }
        $e->throwIfAny();
        $wasDone = $a->stage === 'completed';
        $a->stage = $stage;
        $a->status = $stage === 'completed' ? 'done' : 'open';
        $a->completed_date = $stage === 'completed' ? ($a->completed_date ?? Manila::today()) : null;
        if ($notes !== null) {
            $a->notes = $notes ?: null;
        }
        $a->save();
        if ($stage === 'completed' && ! $wasDone) {
            $a->client?->update(['last_contacted_at' => Manila::today()]);
        }
    }

    public function removeAfterSale(string $id): void
    {
        $this->findAfter($id)->delete();
    }
}
