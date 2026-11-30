<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Daily unit prices (NAVPU) of the PRULink Peso Funds, read from Pru Life UK's public fund prices page.
 * Public data, the same for every advisor, so the table is not per user. Used to estimate today's fund values
 * (units from the client's last Policy Information Report × latest price).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('fund_prices', function (Blueprint $table) {
            $table->id();
            $table->string('fund_key', 80);                    // normalized name, e.g. "equity", "globaltechnavigator"
            $table->string('fund_name', 120);                  // as printed on the page
            $table->string('risk_class', 20)->nullable();      // Conservative | Moderate | Aggressive
            $table->date('price_date');
            $table->decimal('unit_price', 12, 5);
            $table->decimal('daily_change_pct', 7, 2)->nullable();
            $table->string('source', 10)->default('website'); // website | manual
            $table->timestamps();

            $table->unique(['fund_key', 'price_date']);
            $table->index('price_date');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('fund_prices');
    }
};
