<?php

namespace App\Services;

use App\Exceptions\BusinessRuleException;
use App\Models\AfterSale;
use App\Models\Client;
use App\Models\Document;
use App\Models\Policy;
use App\Models\PolicyDelivery;
use App\Models\PolicyReview;
use App\Models\User;
use App\Support\Errors;
use App\Support\Manila;
use App\Support\StoredFiles;
use App\Support\Uploads;
use Illuminate\Database\Eloquent\ModelNotFoundException;

/** Policy Review, Policy Delivery and After Sales (port of src/services/adapters/mock/servicing.ts). */
final class ServicingService
{
    public const AFTER_SALES_TYPES = ['welcome_call', 'thank_you', 'check_in', 'service_request', 'customer_info_update', 'claim_assistance'];

    public const DELIVERY_METHODS = ['in_person', 'courier', 'email'];

    public function __construct(private readonly User $user) {}

    private function touch(?Client $c): void
    {
        $c?->update(['last_contacted_at' => Manila::today()]);
    }

    private function ownedPolicy($q)
    {
        return $q->whereHas('policy', fn ($p) => $p->where('user_id', $this->user->id));
    }

    /** A delivery record is opened for every policy once it is in force (Policy Delivery tracks it from there). */
    public static function ensureDelivery(Policy $p): void
    {
        if ($p->isActive() && ! $p->delivery()->exists()) {
            $p->delivery()->create(['status' => 'for_delivery', 'method' => 'in_person']);
        }
    }

    private static function clean(array $row): array
    {
        return array_filter($row, fn ($v) => $v !== null);
    }

    // ------------------------------------------------------------------ reviews

    private function reviewOverdue(PolicyReview $r): bool
    {
        $date = ($r->scheduled_date ?? $r->due_date)->toDateString();

        return in_array($r->status, ['to_schedule', 'scheduled'], true) && $date < Manila::today();
    }

    private function reviewRow(PolicyReview $r): array
    {
        $p = $r->policy;

        return self::clean([
            'id' => (string) $r->id, 'policyId' => (string) $r->policy_id, 'clientId' => (string) $p->client_id, 'dueDate' => $r->due_date->toDateString(),
            'status' => $r->status, 'scheduledDate' => $r->scheduled_date?->toDateString(), 'completedDate' => $r->completed_date?->toDateString(),
            'outcome' => $r->outcome, 'notes' => $r->notes, 'clientName' => ClientService::fullName($p->client), 'policyNumber' => $p->policy_number,
            'productName' => $p->product_name, 'overdue' => $this->reviewOverdue($r),
        ]);
    }

    public function reviews(array $q): array
    {
        $status = $q['status'] ?? 'all';
        $text = mb_strtolower(trim((string) ($q['q'] ?? '')));
        $open = fn ($x) => in_array($x['status'], ['to_schedule', 'scheduled'], true);
        $rows = $this->ownedPolicy(PolicyReview::query())->with('policy.client')->get()->map(fn ($r) => $this->reviewRow($r))
            ->filter(fn ($r) => $status === 'all' || ($status === 'overdue' ? $r['overdue'] : $r['status'] === $status))
            ->filter(fn ($r) => $text === '' || str_contains(mb_strtolower("{$r['clientName']} {$r['policyNumber']} {$r['productName']}"), $text))
            ->values()->all();
        usort($rows, fn ($a, $b) => ((int) $open($b) - (int) $open($a)) ?: ($open($a)
            ? strcmp($a['scheduledDate'] ?? $a['dueDate'], $b['scheduledDate'] ?? $b['dueDate'])
            : strcmp($b['dueDate'], $a['dueDate'])));

        return $rows;
    }

    private function findReview(string $id): PolicyReview
    {
        return $this->ownedPolicy(PolicyReview::query())->with('policy.client')->find($id) ?? throw (new ModelNotFoundException)->setModel('Review');
    }

    public function createReview(array $in): string
    {
        $p = isset($in['policyId']) ? Policy::ownedBy($this->user)->find($in['policyId']) : null;
        if (! $p) {
            Errors::fail('policyId', 'Choose a policy.');
        }
        if (! $p->isActive()) {
            Errors::fail('policyId', 'Reviews are for In force or Reinstated policies.');
        }
        if (! Manila::isValidDate($in['dueDate'] ?? null)) {
            Errors::fail('dueDate', 'Enter a valid date.');
        }
        if ($p->reviews()->whereIn('status', ['to_schedule', 'scheduled'])->exists()) {
            Errors::fail('policyId', 'This policy already has an open review.');
        }

        return (string) $p->reviews()->create(['due_date' => $in['dueDate'], 'status' => 'to_schedule'])->id;
    }

    public function scheduleReview(string $id, string $date): void
    {
        $r = $this->findReview($id);
        if (! in_array($r->status, ['to_schedule', 'scheduled'], true)) {
            throw new BusinessRuleException('BR-REV-01', 'Only open reviews can be scheduled.');
        }
        if (! Manila::isValidDate($date)) {
            Errors::fail('date', 'Enter a valid date.');
        }
        if (Manila::daysFromToday($date) < 0) {
            Errors::fail('date', 'Choose today or a future date.');
        }
        $r->update(['status' => 'scheduled', 'scheduled_date' => $date]);
        ActivityFeed::push($this->user, 'task', 'Policy review scheduled with '.ClientService::fullName($r->policy->client), $r->policy->client_id);
    }

    public function completeReview(string $id, array $in): void
    {
        $r = $this->findReview($id);
        if (! in_array($r->status, ['to_schedule', 'scheduled'], true)) {
            throw new BusinessRuleException('BR-REV-01', 'Only open reviews can be completed.');
        }
        $e = new Errors;
        $outcome = trim((string) ($in['outcome'] ?? ''));
        if (mb_strlen($outcome) < 3 || mb_strlen($outcome) > 100) {
            $e->add('outcome', 'Describe the outcome in 3–100 characters.');
        }
        if (mb_strlen((string) ($in['notes'] ?? '')) > 1000) {
            $e->add('notes', 'Notes are limited to 1,000 characters.');
        }
        $e->throwIfAny();
        $r->update(['status' => 'completed', 'completed_date' => Manila::today(), 'outcome' => $outcome, 'notes' => trim((string) ($in['notes'] ?? '')) ?: null]);
        $this->touch($r->policy->client);
        ActivityFeed::push($this->user, 'task', 'Completed policy review with '.ClientService::fullName($r->policy->client), $r->policy->client_id);
    }

    public function skipReview(string $id, string $reason): void
    {
        $r = $this->findReview($id);
        if ($r->status === 'completed') {
            throw new BusinessRuleException('BR-REV-01', 'A completed review cannot be skipped.');
        }
        if (mb_strlen(trim($reason)) < 5) {
            Errors::fail('reason', 'Give a reason (at least 5 characters).');
        }
        $r->update(['status' => 'skipped', 'notes' => mb_substr(trim($reason), 0, 1000)]);
    }

    public function reopenReview(string $id): void
    {
        $r = $this->findReview($id);
        if (! in_array($r->status, ['completed', 'skipped'], true)) {
            throw new BusinessRuleException('BR-REV-01', 'Only completed or skipped reviews can be reopened.');
        }
        $r->update(['status' => 'to_schedule', 'scheduled_date' => null, 'completed_date' => null, 'outcome' => null]);
    }

    // ------------------------------------------------------------------ deliveries

    private function deliveryRow(PolicyDelivery $d): array
    {
        $p = $d->policy;

        return self::clean([
            'id' => (string) $d->id, 'policyId' => (string) $d->policy_id, 'clientId' => (string) $p->client_id, 'status' => $d->status, 'method' => $d->method,
            'scheduledDate' => $d->scheduled_date?->toDateString(), 'deliveredDate' => $d->delivered_date?->toDateString(),
            'signedDocumentName' => $d->documents->first()?->original_name, 'signedDocumentUrl' => StoredFiles::url($d->documents->first()), 'notes' => $d->notes,
            'clientName' => ClientService::fullName($p->client), 'policyNumber' => $p->policy_number, 'productName' => $p->product_name,
        ]);
    }

    public function deliveries(array $q): array
    {
        $order = ['for_delivery' => 0, 'scheduled' => 1, 'delivered' => 2, 'signed_returned' => 3];
        $status = $q['status'] ?? 'all';
        $text = mb_strtolower(trim((string) ($q['q'] ?? '')));
        $rows = $this->ownedPolicy(PolicyDelivery::query())->with(['policy.client', 'documents'])->get()->map(fn ($d) => $this->deliveryRow($d))
            ->filter(fn ($d) => ! $status || $status === 'all' || $d['status'] === $status)
            ->filter(fn ($d) => $text === '' || str_contains(mb_strtolower("{$d['clientName']} {$d['policyNumber']}"), $text))
            ->values()->all();
        usort($rows, fn ($a, $b) => ($order[$a['status']] <=> $order[$b['status']]) ?: strcmp($a['scheduledDate'] ?? '9999', $b['scheduledDate'] ?? '9999'));

        return $rows;
    }

    private function findDelivery(string $id): PolicyDelivery
    {
        return $this->ownedPolicy(PolicyDelivery::query())->with('policy.client')->find($id) ?? throw (new ModelNotFoundException)->setModel('Delivery');
    }

    public function scheduleDelivery(string $id, array $in): void
    {
        $d = $this->findDelivery($id);
        if (! in_array($d->status, ['for_delivery', 'scheduled'], true)) {
            throw new BusinessRuleException('BR-DLV-01', 'Only policies still waiting for delivery can be scheduled.');
        }
        $date = (string) ($in['date'] ?? '');
        if (! Manila::isValidDate($date)) {
            Errors::fail('date', 'Enter a valid date.');
        }
        if (Manila::daysFromToday($date) < 0) {
            Errors::fail('date', 'Choose today or a future date.');
        }
        if (! in_array($in['method'] ?? '', self::DELIVERY_METHODS, true)) {
            Errors::fail('method', 'Choose a delivery method.');
        }
        $d->update(['status' => 'scheduled', 'scheduled_date' => $date, 'method' => $in['method']]);
        ActivityFeed::push($this->user, 'policy', 'Delivery scheduled for '.ClientService::fullName($d->policy->client), $d->policy->client_id);
    }

    public function markDelivered(string $id, string $date): void
    {
        $d = $this->findDelivery($id);
        if (! in_array($d->status, ['for_delivery', 'scheduled'], true)) {
            throw new BusinessRuleException('BR-DLV-01', 'This policy is already delivered.');
        }
        if (! Manila::isValidDate($date)) {
            Errors::fail('date', 'Enter a valid date.');
        }
        if (Manila::daysFromToday($date) > 0) {
            Errors::fail('date', 'The delivery date cannot be in the future.');
        }
        $d->update(['status' => 'delivered', 'delivered_date' => $date]);
        $this->touch($d->policy->client);
        ActivityFeed::push($this->user, 'policy', 'Policy delivered to '.ClientService::fullName($d->policy->client), $d->policy->client_id);
    }

    /** Saves the signed acknowledgement (the file itself when sent, plus its details); replaces an earlier one. */
    public function attachSigned(string $id, array $file): void
    {
        $d = $this->findDelivery($id);
        if (! in_array($d->status, ['delivered', 'signed_returned'], true)) {
            throw new BusinessRuleException('BR-DLV-02', 'Mark the policy as delivered before attaching the signed acknowledgement.');
        }
        $name = (string) ($file['name'] ?? '');
        if ($err = Uploads::check($name, (int) ($file['sizeBytes'] ?? 0), $file['mimeType'] ?? null)) {
            Errors::fail('file', $err);
        }
        $bytes = StoredFiles::decode($file['content'] ?? null, $name);
        $d->documents()->get()->each->delete(); // through the model, so an earlier stored file goes too
        $doc = new Document(['category' => 'signed_acknowledgement', 'original_name' => mb_substr($name, 0, 160), 'mime_type' => $file['mimeType'] ?: 'application/pdf', 'size_bytes' => (int) $file['sizeBytes']]);
        $doc->user_id = $this->user->id;
        if ($bytes !== null) {
            StoredFiles::put($doc, $bytes, $name);
        }
        $d->documents()->save($doc);
        $d->update(['status' => 'signed_returned']);
    }

    // ------------------------------------------------------------------ after sales

    private function afterRow(AfterSale $a): array
    {
        return self::clean([
            'id' => (string) $a->id, 'clientId' => (string) $a->client_id, 'policyId' => $a->policy_id ? (string) $a->policy_id : null, 'type' => $a->type,
            'status' => $a->status, 'dueDate' => $a->due_date->toDateString(), 'completedDate' => $a->completed_date?->toDateString(), 'notes' => $a->notes,
            'clientName' => $a->client ? ClientService::fullName($a->client) : 'Unknown client', 'policyNumber' => $a->policy?->policy_number,
            'overdue' => $a->status === 'open' && $a->due_date->toDateString() < Manila::today(),
        ]);
    }

    public function afterSales(array $q): array
    {
        $status = $q['status'] ?? 'all';
        $text = mb_strtolower(trim((string) ($q['q'] ?? '')));
        $rows = AfterSale::ownedBy($this->user)->with(['client', 'policy'])->get()->map(fn ($a) => $this->afterRow($a))
            ->filter(fn ($a) => $status === 'all' || ($status === 'overdue' ? $a['overdue'] : $a['status'] === $status))
            ->filter(fn ($a) => $text === '' || str_contains(mb_strtolower($a['clientName'].' '.($a['policyNumber'] ?? '')), $text))
            ->values()->all();
        usort($rows, fn ($a, $b) => ((int) ($b['status'] === 'open') - (int) ($a['status'] === 'open')) ?: ($a['status'] === 'open' ? strcmp($a['dueDate'], $b['dueDate']) : strcmp($b['dueDate'], $a['dueDate'])));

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
            $e->add('clientId', 'Choose a client.');
        }
        $policyId = ($in['policyId'] ?? null) ?: null;
        if ($policyId && ! Policy::ownedBy($this->user)->whereKey($policyId)->where('client_id', $client?->id)->exists()) {
            $e->add('policyId', 'That policy does not belong to this client.');
        }
        if (! in_array($in['type'] ?? '', self::AFTER_SALES_TYPES, true)) {
            $e->add('type', 'Choose a type.');
        }
        $due = (string) ($in['dueDate'] ?? '');
        if (! Manila::isValidDate($due)) {
            $e->add('dueDate', 'Enter a valid date.');
        } elseif (Manila::daysFromToday($due) > 365) {
            $e->add('dueDate', 'The date is more than a year away.');
        }
        if (mb_strlen((string) ($in['notes'] ?? '')) > 500) {
            $e->add('notes', 'Notes are limited to 500 characters.');
        }
        $e->throwIfAny();
        $a = new AfterSale(['client_id' => $client->id, 'policy_id' => $policyId, 'type' => $in['type'], 'status' => 'open', 'due_date' => $due, 'notes' => trim((string) ($in['notes'] ?? '')) ?: null]);
        $a->user_id = $this->user->id;
        $a->save();
        ActivityFeed::push($this->user, 'client', 'After-sales follow-up added for '.ClientService::fullName($client), $client->id);

        return (string) $a->id;
    }

    public function completeAfterSale(string $id, ?string $notes): void
    {
        $a = $this->findAfter($id);
        if ($a->status === 'done') {
            throw new BusinessRuleException('BR-AFS-01', 'This follow-up is already done.');
        }
        if (mb_strlen((string) $notes) > 500) {
            Errors::fail('notes', 'Notes are limited to 500 characters.');
        }
        $a->status = 'done';
        $a->completed_date = Manila::today();
        if (trim((string) $notes) !== '') {
            $a->notes = trim($notes);
        }
        $a->save();
        $this->touch($a->client);
    }

    public function reopenAfterSale(string $id): void
    {
        $this->findAfter($id)->update(['status' => 'open', 'completed_date' => null]);
    }

    public function removeAfterSale(string $id): void
    {
        $this->findAfter($id)->delete();
    }
}
