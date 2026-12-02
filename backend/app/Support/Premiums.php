<?php

namespace App\Support;

use App\Models\Installment;

/**
 * Premium rules (BR-PRM), port of the React app's lib/premiums.ts. Status is derived, never stored, and a late
 * premium never changes the policy's status (BR-PRM-06). Expects `payments` to be loaded on the installment.
 */
final class Premiums
{
    /** Billing frequencies. "single" (Single Pay Premium) is paid once, at issue: it has no premium schedule. */
    public const MODE_MONTHS = ['monthly' => 1, 'quarterly' => 3, 'semi_annual' => 6, 'annual' => 12, 'single' => 12];

    public const MODE_PER_YEAR = ['monthly' => 12, 'quarterly' => 4, 'semi_annual' => 2, 'annual' => 1];

    /** Annualized premium (APE). A single premium counts at 10% (the usual APE rule for single-pay plans). */
    public static function annual(int $installmentCents, string $mode): int
    {
        if ($mode === 'single') {
            return intdiv($installmentCents, 10);
        }

        return $installmentCents * (self::MODE_PER_YEAR[$mode] ?? 1);
    }

    public static function paid(Installment $i): int
    {
        return (int) $i->payments->sum('amount_cents');
    }

    public static function verified(Installment $i): int
    {
        return (int) $i->payments->whereNotNull('verified_at')->sum('amount_cents');
    }

    public static function balance(Installment $i): int
    {
        return max(0, $i->amount_cents - self::paid($i));
    }

    public static function dueDate(Installment $i): string
    {
        return $i->due_date->toDateString();
    }

    /** A balance remains and the due date has passed (partial payments included). */
    public static function isOverdue(Installment $i, ?string $today = null): bool
    {
        $today ??= Manila::today();

        return ! $i->waived && self::paid($i) < $i->amount_cents && self::dueDate($i) < $today;
    }

    /** paid | pending_verification | partial | overdue | not_yet_due */
    public static function status(Installment $i, ?string $today = null): string
    {
        $today ??= Manila::today();
        if ($i->waived) {
            return 'paid';
        }
        $paid = self::paid($i);
        if ($paid >= $i->amount_cents) {
            return self::verified($i) >= $i->amount_cents ? 'paid' : 'pending_verification';
        }
        if ($paid > 0) {
            return 'partial';
        }

        return self::dueDate($i) < $today ? 'overdue' : 'not_yet_due';
    }

    public static function daysOverdue(Installment $i, ?string $today = null): int
    {
        $today ??= Manila::today();

        return self::isOverdue($i, $today) ? Manila::diffDays(self::dueDate($i), $today) : 0;
    }
}
