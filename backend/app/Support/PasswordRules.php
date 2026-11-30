<?php

namespace App\Support;

use Illuminate\Validation\Rules\Password;

/** One password policy for sign-up (artisan), reset and change: at least 10 characters with letters and numbers. */
final class PasswordRules
{
    public static function strong(): Password
    {
        return Password::min(10)->letters()->numbers();
    }
}
