<?php

namespace App\Services;

use App\Exceptions\BusinessRuleException;
use App\Models\Client;
use App\Models\NewBusinessCase;
use App\Models\Opportunity;
use App\Models\User;
use App\Support\Errors;
use App\Support\Manila;
use Illuminate\Database\Eloquent\ModelNotFoundException;

/**
 * New Business (applications) and the Pipeline (port of src/services/adapters/mock/sales.ts).
 * Requirement checklist: no proof of income; the medical exam is needed only when switched on.
 */
final class SalesService
{
    public const REQUIREMENTS = [
        ['key' => 'application', 'label' => 'Signed application', 'conditional' => false],
        ['key' => 'valid_id', 'label' => 'Valid ID', 'conditional' => false],
        ['key' => 'medical', 'label' => 'Medical exam results', 'conditional' => true],
        ['key' => 'initial_premium', 'label' => 'Initial premium paid', 'conditional' => false],
    ];

    public const FORWARD = ['submitted', 'requirements', 'underwriting', 'approved', 'issued'];

    public const STAGES = [...self::FORWARD, 'declined'];

    public const PROBABILITY = ['lead' => 10, 'initial_contact' => 20, 'needs_analysis' => 35, 'presentation' => 50, 'follow_up' => 60, 'application' => 80, 'closed_won' => 100, 'closed_lost' => 0];

    private const MIN_APE = 1_000_00;

    private const MAX_APE = 1_000_000_000_00;

    public function __construct(private readonly User $user) {}

    // ------------------------------------------------------------------ new business

    private function caseRow(NewBusinessCase $n): array
    {
        $needed = $n->requirements->where('required', true);
        $closed = in_array($n->stage, ['issued', 'declined'], true);

        return array_filter([
            'id' => (string) $n->id, 'clientId' => (string) $n->client_id, 'productName' => $n->product_name, 'productType' => $n->product_type,
            'apeCents' => $n->ape_cents, 'stage' => $n->stage, 'submittedDate' => $n->submitted_date->toDateString(),
            'requirements' => $n->requirements->sortBy('id')->map(fn ($r) => ['id' => (string) $r->id, 'key' => $r->key, 'label' => $r->label, 'required' => $r->required, 'received' => $r->received])->values()->all(),
            'notes' => $n->notes,
            'clientName' => $n->client ? ClientService::fullName($n->client) : 'Unknown client',
            'clientStatus' => $n->client?->status ?? 'active',
            'receivedCount' => $needed->where('received', true)->count(),
            'neededCount' => $needed->count(),
            'daysOpen' => $closed ? 0 : max(0, Manila::diffDays($n->submitted_date->toDateString(), Manila::today())),
        ], fn ($v) => $v !== null);
    }

    public function cases(array $q): array
    {
        $order = ['requirements' => 0, 'submitted' => 1, 'underwriting' => 2, 'approved' => 3, 'issued' => 4, 'declined' => 5];
        $stage = $q['stage'] ?? 'all';
        $text = mb_strtolower(trim((string) ($q['q'] ?? '')));
        $rows = NewBusinessCase::ownedBy($this->user)->with(['client', 'requirements'])->get()->map(fn ($n) => $this->caseRow($n))
            ->filter(fn ($n) => ! $stage || $stage === 'all' || $n['stage'] === $stage)
            ->filter(fn ($n) => $text === '' || str_contains(mb_strtolower("{$n['clientName']} {$n['productName']}"), $text))
            ->values()->all();
        usort($rows, fn ($a, $b) => ($order[$a['stage']] <=> $order[$b['stage']]) ?: strcmp($b['submittedDate'], $a['submittedDate']));

        return $rows;
    }

    private function findCase(string $id): NewBusinessCase
    {
        return NewBusinessCase::ownedBy($this->user)->with(['client', 'requirements'])->find($id) ?? throw (new ModelNotFoundException)->setModel('Application');
    }

    private function name(NewBusinessCase|Opportunity $x): string
    {
        return $x->client ? ClientService::fullName($x->client) : 'client';
    }

    public function createCase(array $in): string
    {
        $e = new Errors;
        $c = isset($in['clientId']) ? Client::ownedBy($this->user)->find($in['clientId']) : null;
        if (! $c || $c->archived_at) {
            $e->add('clientId', 'Choose a client or prospect.');
        } elseif ($c->status === 'inactive') {
            $e->add('clientId', 'This client is inactive.');
        }
        $product = trim((string) ($in['productName'] ?? ''));
        if (mb_strlen($product) < 2 || mb_strlen($product) > 80) {
            $e->add('productName', 'Enter the product name (2–80 characters).');
        }
        if (! in_array($in['productType'] ?? '', PolicyService::PRODUCT_TYPES, true)) {
            $e->add('productType', 'Choose a product type.');
        }
        $ape = $in['apeCents'] ?? null;
        if (! is_int($ape) || $ape < self::MIN_APE) {
            $e->add('apeCents', 'Annual premium must be at least ₱1,000.');
        } elseif ($ape > self::MAX_APE) {
            $e->add('apeCents', 'Annual premium looks too large.');
        }
        if (mb_strlen((string) ($in['notes'] ?? '')) > 500) {
            $e->add('notes', 'Notes are limited to 500 characters.');
        }
        $e->throwIfAny();
        $n = new NewBusinessCase(['client_id' => $c->id, 'product_name' => $product, 'product_type' => $in['productType'], 'ape_cents' => $ape, 'stage' => 'submitted', 'submitted_date' => Manila::today(), 'notes' => trim((string) ($in['notes'] ?? '')) ?: null]);
        $n->user_id = $this->user->id;
        $n->save();
        $medical = filter_var($in['medicalExamRequired'] ?? false, FILTER_VALIDATE_BOOLEAN);
        foreach (self::REQUIREMENTS as $d) {
            $n->requirements()->create(['key' => $d['key'], 'label' => $d['label'], 'required' => $d['conditional'] ? $medical : true, 'received' => false]);
        }
        ActivityFeed::push($this->user, 'pipeline', 'Application started for '.ClientService::fullName($c).": {$product} (".PaymentService::peso($ape).'/yr)', $c->id);

        return (string) $n->id;
    }

    public function setStage(string $id, string $stage): void
    {
        $n = $this->findCase($id);
        if (! in_array($stage, self::STAGES, true)) {
            Errors::fail('stage', 'Choose a stage.');
        }
        if ($n->stage === $stage) {
            return;
        }
        if ($n->stage === 'issued') {
            throw new BusinessRuleException('BR-NB-01', 'An issued application is closed.');
        }
        if ($stage === 'declined') {
            $n->stage = 'declined';
        } elseif ($n->stage === 'declined') {
            if ($stage !== 'submitted') {
                throw new BusinessRuleException('BR-NB-01', 'A declined application can only be reopened as Submitted.');
            }
            $n->stage = 'submitted';
        } else {
            if (array_search($stage, self::FORWARD, true) < array_search($n->stage, self::FORWARD, true)) {
                throw new BusinessRuleException('BR-NB-01', 'Applications only move forward. Decline it and restart if needed.');
            }
            if ($stage === 'approved' && $n->requirements->where('required', true)->contains('received', false)) {
                throw new BusinessRuleException('BR-NB-02', 'Every needed requirement must be received before approval.');
            }
            if ($stage === 'issued' && $n->stage !== 'approved') {
                throw new BusinessRuleException('BR-NB-03', 'Only an approved application can be marked issued.');
            }
            $n->stage = $stage;
        }
        $n->save();
        ActivityFeed::push($this->user, 'pipeline', "Application for {$this->name($n)} is now ".str_replace('_', ' ', $stage), $n->client_id);
    }

    public function toggleRequirement(string $id, string $reqId): void
    {
        $n = $this->findCase($id);
        if (in_array($n->stage, ['issued', 'declined'], true)) {
            throw new BusinessRuleException('BR-NB-01', 'This application is closed.');
        }
        $r = $n->requirements->firstWhere('id', (int) $reqId) ?? throw (new ModelNotFoundException)->setModel('Requirement');
        if (! $r->required) {
            throw new BusinessRuleException('BR-NB-04', "{$r->label} is not needed for this client. Turn on \"Needs a medical exam\" first.");
        }
        $r->received = ! $r->received;
        $r->received_at = $r->received ? now() : null;
        $r->save();
    }

    public function setMedicalRequired(string $id, bool $required): void
    {
        $n = $this->findCase($id);
        if (in_array($n->stage, ['issued', 'declined'], true)) {
            throw new BusinessRuleException('BR-NB-01', 'This application is closed.');
        }
        $m = $n->requirements->firstWhere('key', 'medical') ?? throw (new ModelNotFoundException)->setModel('Requirement');
        $m->required = $required;
        if (! $required) {
            $m->received = false; // healthy client: nothing to collect
            $m->received_at = null;
        }
        $m->save();
        ActivityFeed::push($this->user, 'pipeline', 'Medical exam '.($required ? 'required' : 'not needed')." for {$this->name($n)}'s application", $n->client_id);
    }

    // ------------------------------------------------------------------ pipeline

    private function oppRow(Opportunity $o): array
    {
        return array_filter([
            'id' => (string) $o->id, 'clientId' => (string) $o->client_id, 'title' => $o->title, 'stage' => $o->stage,
            'expectedPremiumCents' => $o->expected_premium_cents, 'probability' => $o->probability,
            'updatedAt' => $o->updated_at->toDateString(), 'lostReason' => $o->lost_reason,
            'clientName' => $o->client ? ClientService::fullName($o->client) : 'Unknown client',
        ], fn ($v) => $v !== null);
    }

    public function opportunities(): array
    {
        return Opportunity::ownedBy($this->user)->with('client')->orderByDesc('updated_at')->orderByDesc('id')->get()->map(fn ($o) => $this->oppRow($o))->all();
    }

    private function findOpp(string $id): Opportunity
    {
        return Opportunity::ownedBy($this->user)->with('client')->find($id) ?? throw (new ModelNotFoundException)->setModel('Opportunity');
    }

    public function createOpportunity(array $in): string
    {
        $e = new Errors;
        $c = isset($in['clientId']) ? Client::ownedBy($this->user)->find($in['clientId']) : null;
        if (! $c || $c->archived_at) {
            $e->add('clientId', 'Choose a client or prospect.');
        }
        $title = trim((string) ($in['title'] ?? ''));
        if (mb_strlen($title) < 3 || mb_strlen($title) > 120) {
            $e->add('title', 'Enter a title (3–120 characters).');
        }
        $ape = $in['expectedPremiumCents'] ?? null;
        if (! is_int($ape) || $ape < self::MIN_APE) {
            $e->add('expectedPremiumCents', 'Expected premium must be at least ₱1,000.');
        } elseif ($ape > self::MAX_APE) {
            $e->add('expectedPremiumCents', 'Expected premium looks too large.');
        }
        $stage = $in['stage'] ?? '';
        if ($stage === 'closed_lost') {
            $e->add('stage', 'Start the opportunity open, then close it as lost with a reason.');
        } elseif (! array_key_exists($stage, self::PROBABILITY)) {
            $e->add('stage', 'Choose a stage.');
        }
        $e->throwIfAny();
        $o = new Opportunity(['client_id' => $c->id, 'title' => $title, 'stage' => $stage, 'expected_premium_cents' => $ape, 'probability' => self::PROBABILITY[$stage]]);
        $o->user_id = $this->user->id;
        $o->save();
        ActivityFeed::push($this->user, 'pipeline', "New opportunity: {$title}", $c->id);

        return (string) $o->id;
    }

    public function move(string $id, string $stage, ?string $reason): void
    {
        $o = $this->findOpp($id);
        if (! array_key_exists($stage, self::PROBABILITY)) {
            Errors::fail('stage', 'Choose a stage.');
        }
        if ($o->stage === $stage) {
            return;
        }
        if ($stage === 'closed_lost' && mb_strlen(trim((string) $reason)) < 3) {
            Errors::fail('reason', 'Say why it was lost (at least 3 characters).');
        }
        $o->update(['stage' => $stage, 'probability' => self::PROBABILITY[$stage], 'lost_reason' => $stage === 'closed_lost' ? mb_substr(trim($reason), 0, 200) : null]);
        ActivityFeed::push($this->user, 'pipeline', "{$this->name($o)} moved to ".str_replace('_', ' ', $stage), $o->client_id);
    }

    public function removeOpportunity(string $id): void
    {
        $this->findOpp($id)->delete();
    }
}
