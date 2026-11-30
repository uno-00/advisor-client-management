<?php

namespace App\Services;

use App\Exceptions\BusinessRuleException;
use App\Models\Document;
use App\Models\Installment;
use App\Models\Payment;
use App\Models\Policy;
use App\Models\User;
use App\Support\Errors;
use App\Support\Manila;
use App\Support\Premiums;
use App\Support\StoredFiles;
use App\Support\Uploads;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Collection;

/**
 * Premium payments (port of src/services/adapters/mock/payments.ts). Overdue/partial are derived, never stored,
 * and a late premium never changes the policy's status (BR-PRM-06).
 */
final class PaymentService
{
    private const STATUS_ORDER = ['overdue' => 0, 'partial' => 1, 'pending_verification' => 2, 'not_yet_due' => 3, 'paid' => 4];

    public function __construct(private readonly User $user, private readonly AuditLogger $audit) {}

    public static function peso(int $cents): string
    {
        return '₱'.number_format($cents / 100, 2);
    }

    /** Installments of the advisor's active (In force / Reinstated) policies. @return Collection<int, Installment> */
    public function live(): Collection
    {
        PolicyService::topUpSchedules($this->user); // keep the rolling premium schedule current

        return Installment::query()
            ->whereHas('policy', fn ($q) => $q->where('user_id', $this->user->id)->whereIn('status', Policy::ACTIVE_STATUSES))
            ->with(['payments.documents', 'policy.client'])
            ->get();
    }

    public function findInstallment(string $id): Installment
    {
        return Installment::query()->whereKey($id)->whereHas('policy', fn ($q) => $q->where('user_id', $this->user->id))
            ->with(['payments', 'policy.client'])->first()
            ?? throw (new ModelNotFoundException)->setModel(Installment::class);
    }

    public static function presentPayment(Payment $p): array
    {
        return array_filter([
            'id' => (string) $p->id,
            'date' => $p->paid_on->toDateString(),
            'amountCents' => $p->amount_cents,
            'method' => $p->method,
            'reference' => $p->reference,
            'verified' => $p->verified_at !== null,
            'receiptName' => $p->relationLoaded('documents') ? $p->documents->first()?->original_name : null,
            'receiptUrl' => $p->relationLoaded('documents') ? StoredFiles::url($p->documents->first()) : null,
        ], fn ($v) => $v !== null);
    }

    public static function row(Installment $i, string $today): array
    {
        return array_merge([
            'installmentId' => (string) $i->id,
            'policyId' => (string) $i->policy_id,
            'policyNumber' => $i->policy->policy_number,
            'ownerId' => (string) $i->policy->client_id,
            'ownerName' => ClientService::fullName($i->policy->client),
        ], array_diff_key(PolicyService::presentInstallmentRow($i, $today), ['id' => true]), [
            'payments' => $i->payments->sortBy('paid_on')->map(fn ($p) => self::presentPayment($p))->values()->all(),
        ]);
    }

    public function filteredRows(array $q): array
    {
        $today = Manila::today();
        $text = mb_strtolower(trim((string) ($q['q'] ?? '')));
        $status = $q['status'] ?? 'all';
        $rows = $this->live()->map(fn ($i) => self::row($i, $today))
            ->filter(fn ($r) => $status === 'all' || ($status === 'overdue' ? $r['overdue'] : $r['status'] === $status))
            ->filter(fn ($r) => $text === '' || str_contains(mb_strtolower("{$r['policyNumber']} {$r['ownerName']}"), $text))
            ->values()->all();
        $sort = $q['sort'] ?? 'dueDate';
        $dir = ($q['dir'] ?? 'asc') === 'desc' ? -1 : 1;
        $cmp = match ($sort) {
            'owner' => fn ($a, $b) => strcmp($a['ownerName'], $b['ownerName']),
            'amount' => fn ($a, $b) => $a['amountCents'] <=> $b['amountCents'],
            'status' => fn ($a, $b) => self::STATUS_ORDER[$a['status']] <=> self::STATUS_ORDER[$b['status']],
            default => fn ($a, $b) => strcmp($a['dueDate'], $b['dueDate']),
        };
        usort($rows, fn ($a, $b) => ($cmp($a, $b) * $dir) ?: (strcmp($a['dueDate'], $b['dueDate']) ?: strcmp($a['policyNumber'], $b['policyNumber'])));

        return $rows;
    }

    public function summary(): array
    {
        $today = Manila::today();
        $from = Manila::startOfMonth($today);
        $to = Manila::endOfMonth($today);
        $rows = $this->live();
        $counts = ['paid' => 0, 'pending_verification' => 0, 'partial' => 0, 'overdue' => 0, 'not_yet_due' => 0];
        $rows->each(function ($i) use (&$counts, $today) {
            $counts[Premiums::status($i, $today)]++;
        });
        $overdue = $rows->filter(fn ($i) => Premiums::isOverdue($i, $today));
        $inMonth = fn (string $d) => $d >= $from && $d <= $to;

        return [
            'dueThisMonthCents' => (int) $rows->filter(fn ($i) => $inMonth($i->due_date->toDateString()))->sum('amount_cents'),
            'collectedThisMonthCents' => (int) $rows->flatMap(fn ($i) => $i->payments)->filter(fn ($p) => $p->verified_at && $inMonth($p->paid_on->toDateString()))->sum('amount_cents'),
            'overdueCents' => (int) $overdue->sum(fn ($i) => Premiums::balance($i)),
            'overdueCount' => $overdue->count(),
            'counts' => $counts,
        ];
    }

    public function record(Installment $inst, array $in): Payment
    {
        $policy = $inst->policy;
        if (! $policy->isActive()) {
            throw new BusinessRuleException('BR-PRM-01', 'Payments can only be recorded on In force or Reinstated policies.');
        }
        // Advisor's rule: a payment always settles the OLDEST unpaid installment first. A late payment (e.g. paid on
        // Dec 11 for the Nov 28 premium) goes to Nov 28 even if it was entered on the next installment's row.
        $oldest = $policy->installments()->with('payments')->where('waived', false)
            ->whereDate('due_date', '<', $inst->due_date->toDateString())->orderBy('due_date')->get()
            ->first(fn (Installment $i) => Premiums::balance($i) > 0);
        if ($oldest) {
            $oldest->setRelation('policy', $policy);
            $inst = $oldest;
        }
        $e = new Errors;
        $balance = Premiums::balance($inst);
        $amount = $in['amountCents'] ?? null;
        if (! is_int($amount) || $amount <= 0) {
            $e->add('amountCents', 'Enter an amount above zero.');
        } elseif ($amount > $balance) {
            $e->add('amountCents', $balance === 0 ? 'This installment is already fully paid.' : 'The amount is more than the balance of '.self::peso($balance).'.');
        }
        $date = (string) ($in['date'] ?? '');
        if (! Manila::isValidDate($date)) {
            $e->add('date', 'Enter a valid payment date.');
        } elseif (Manila::daysFromToday($date) > 0) {
            $e->add('date', 'The payment date cannot be in the future.');
        }
        if (! in_array($in['method'] ?? '', PolicyService::METHODS, true)) {
            $e->add('method', 'Choose a payment method.');
        }
        if (mb_strlen((string) ($in['reference'] ?? '')) > 60) {
            $e->add('reference', 'Keep the reference under 60 characters.');
        }
        $receipt = $in['receipt'] ?? null;
        if (is_array($receipt) && ($err = Uploads::check((string) ($receipt['name'] ?? ''), (int) ($receipt['sizeBytes'] ?? 0), $receipt['mimeType'] ?? null))) {
            $e->add('receipt', $err);
        }
        $e->throwIfAny();
        $receiptBytes = is_array($receipt) ? StoredFiles::decode($receipt['content'] ?? null, (string) $receipt['name'], 'receipt') : null;

        // New payments are unverified until the advisor checks them against the receipt or statement.
        $pay = $inst->payments()->create(['paid_on' => $date, 'amount_cents' => $amount, 'method' => $in['method'], 'reference' => trim((string) ($in['reference'] ?? '')) ?: null]);
        if (is_array($receipt)) {
            $doc = new Document(['category' => 'receipt', 'original_name' => mb_substr($receipt['name'], 0, 160), 'mime_type' => $receipt['mimeType'] ?: 'application/pdf', 'size_bytes' => (int) $receipt['sizeBytes']]);
            $doc->user_id = $this->user->id;
            if ($receiptBytes !== null) {
                StoredFiles::put($doc, $receiptBytes, (string) $receipt['name']);
            }
            $pay->documents()->save($doc);
        }
        $pay->load('documents');
        $owner = ClientService::fullName($policy->client);
        ActivityFeed::push($this->user, 'payment', 'Payment of '.self::peso($amount)." recorded — {$owner} ({$policy->policy_number}, premium due ".EmailService::formatDate($inst->due_date->toDateString()).')', $policy->client_id);
        $this->audit->log('Recorded payment', "{$policy->policy_number} · ".self::peso($amount), $this->user);

        return $pay;
    }

    private function findPayment(Installment $inst, string $paymentId): Payment
    {
        return $inst->payments()->whereKey($paymentId)->first() ?? throw (new ModelNotFoundException)->setModel(Payment::class);
    }

    public function verify(Installment $inst, string $paymentId): void
    {
        $pay = $this->findPayment($inst, $paymentId);
        $pay->update(['verified_at' => now(), 'verified_by' => $this->user->id]);
        $this->audit->log('Verified payment', "{$inst->policy->policy_number} · ".self::peso($pay->amount_cents), $this->user);
    }

    public function remove(Installment $inst, string $paymentId): void
    {
        $pay = $this->findPayment($inst, $paymentId);
        if ($pay->verified_at) {
            throw new BusinessRuleException('BR-PRM-04', 'A verified payment is an accounting record and cannot be deleted.');
        }
        $pay->documents()->get()->each->delete(); // through the model, so the stored receipt goes too
        $pay->delete();
        $this->audit->log('Removed unverified payment', "{$inst->policy->policy_number} · ".self::peso($pay->amount_cents), $this->user);
    }
}
