<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Keeps the order of the funds as listed on Pru Life UK's page, so the Fund Prices page shows them the same way. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('fund_prices', function (Blueprint $table) {
            $table->unsignedSmallInteger('position')->default(0)->after('risk_class');
        });
    }

    public function down(): void
    {
        Schema::table('fund_prices', fn (Blueprint $t) => $t->dropColumn('position'));
    }
};
