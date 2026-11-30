<?php

namespace App\Support;

/** Philippine mobile numbers, stored as 09XXXXXXXXX. Port of the React app's lib/phone.ts. */
final class Phone
{
    public static function normalize(?string $input): string
    {
        $digits = preg_replace('/[^\d+]/', '', (string) $input);
        if (str_starts_with($digits, '+63')) {
            return '0'.substr($digits, 3);
        }
        if (str_starts_with($digits, '63') && strlen($digits) === 12) {
            return '0'.substr($digits, 2);
        }
        if (preg_match('/^9\d{9}$/', $digits)) {
            return '0'.$digits;
        }

        return $digits;
    }

    public static function isPhMobile(?string $input): bool
    {
        return (bool) preg_match('/^09\d{9}$/', self::normalize($input));
    }
}
