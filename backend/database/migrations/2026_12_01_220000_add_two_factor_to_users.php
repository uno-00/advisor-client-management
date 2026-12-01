<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Two-step sign-in with an authenticator app (TOTP). The secret and the backup codes are stored encrypted (the codes
 * as hashes); two-step is on only once the first code was confirmed. last_step stops a code from being used twice.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $t) {
            $t->text('two_factor_secret')->nullable()->after('password');
            $t->text('two_factor_recovery_codes')->nullable()->after('two_factor_secret');
            $t->timestamp('two_factor_confirmed_at')->nullable()->after('two_factor_recovery_codes');
            $t->unsignedBigInteger('two_factor_last_step')->nullable()->after('two_factor_confirmed_at');
        });
    }

    public function down(): void
    {
        Schema::table('users', fn (Blueprint $t) => $t->dropColumn(['two_factor_secret', 'two_factor_recovery_codes', 'two_factor_confirmed_at', 'two_factor_last_step']));
    }
};
