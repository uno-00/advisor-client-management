<?php

namespace App\Support;

use Carbon\CarbonImmutable;

/**
 * Business dates are Manila calendar dates as 'Y-m-d' strings (same as the React app's lib/manila.ts).
 * Port of: todayManila, addDays, addMonths (day clamped), diffDays, nextOccurrence (Feb 29 → Feb 28), ageOn, months.
 */
final class Manila
{
    public static function today(): string
    {
        return CarbonImmutable::now('Asia/Manila')->toDateString();
    }

    private static function d(string $iso): CarbonImmutable
    {
        return CarbonImmutable::createFromFormat('!Y-m-d', $iso, 'UTC');
    }

    public static function isValidDate(?string $iso): bool
    {
        if (! is_string($iso) || ! preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $iso, $m)) {
            return false;
        }

        return checkdate((int) $m[2], (int) $m[3], (int) $m[1]);
    }

    /**
     * A send-at moment typed in Manila time: "Y-m-d\TH:i" (from the app's date-and-time field), "Y-m-d H:i", or a
     * bare "Y-m-d" (treated as 8:00 AM). Returns the moment (Manila), or null when it is not a valid date/time.
     */
    public static function parseScheduleAt(?string $value): ?CarbonImmutable
    {
        if (! is_string($value)) {
            return null;
        }
        $value = trim($value);
        if (self::isValidDate($value)) {
            $value .= 'T08:00';
        }
        if (! preg_match('/^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::\d{2})?$/', $value, $m) || ! self::isValidDate($m[1]) || (int) $m[2] > 23 || (int) $m[3] > 59) {
            return null;
        }

        return CarbonImmutable::createFromFormat('Y-m-d H:i', "{$m[1]} {$m[2]}:{$m[3]}", 'Asia/Manila');
    }

    public static function addDays(string $iso, int $days): string
    {
        return self::d($iso)->addDays($days)->toDateString();
    }

    /** Adds months, clamping the day to the target month's last day (Jan 31 + 1 month = Feb 28/29). */
    public static function addMonths(string $iso, int $months): string
    {
        return self::d($iso)->addMonthsNoOverflow($months)->toDateString();
    }

    /** Whole days from $a to $b (b − a). */
    public static function diffDays(string $a, string $b): int
    {
        return (int) self::d($a)->diffInDays(self::d($b), false);
    }

    public static function daysFromToday(string $iso): int
    {
        return self::diffDays(self::today(), $iso);
    }

    public static function startOfMonth(string $iso): string
    {
        return substr($iso, 0, 8).'01';
    }

    public static function endOfMonth(string $iso): string
    {
        return self::d(self::startOfMonth($iso))->endOfMonth()->toDateString();
    }

    public static function monthKey(string $iso): string
    {
        return substr($iso, 0, 7);
    }

    /** 'Nov' style label for a 'Y-m' key. */
    public static function monthLabel(string $key): string
    {
        return CarbonImmutable::createFromFormat('!Y-m', $key, 'UTC')->format('M');
    }

    /**
     * Next yearly occurrence (birthday, policy anniversary) on/after $from.
     *
     * @return array{date: string, year: int, count: int} count = age turned / policy year reached
     */
    public static function nextOccurrence(string $source, ?string $from = null): array
    {
        $from ??= self::today();
        $sy = (int) substr($source, 0, 4);
        $md = substr($source, 5);
        $year = (int) substr($from, 0, 4);
        $make = function (int $y) use ($md): string {
            [$m, $day] = array_map('intval', explode('-', $md));
            if ($m === 2 && $day === 29 && ! checkdate(2, 29, $y)) {
                $day = 28;
            }

            return sprintf('%04d-%02d-%02d', $y, $m, $day);
        };
        $date = $make($year);
        if ($date < $from) {
            $year++;
            $date = $make($year);
        }

        return ['date' => $date, 'year' => $year, 'count' => $year - $sy];
    }

    public static function ageOn(string $birth, ?string $on = null): int
    {
        $on ??= self::today();
        $age = (int) substr($on, 0, 4) - (int) substr($birth, 0, 4);
        if (substr($on, 5) < substr($birth, 5)) {
            $age--;
        }

        return $age;
    }
}
