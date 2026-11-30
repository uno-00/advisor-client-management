<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Fields from the insurer's Policy Information Report (PRISM) that the system did not have yet.
 * Additive only: new nullable columns and two new tables; existing data is untouched.
 *  - policies: plan code, effective date, branch, currency, premium status, non-forfeiture, dividend, cash value,
 *    paid-to date, single premium
 *  - policy_riders: the plan/rider lines (code, description, sum assured, contract and premium status)
 *  - policy_funds: fund details of investment-linked policies (units, unit price, price date, fund value)
 *  - policy_beneficiaries: birth date and designation (primary/secondary, revocable/irrevocable)
 *  - clients: a mailing address separate from the residence address
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('policies', function (Blueprint $table) {
            $table->string('plan_code', 12)->nullable()->after('product_type');
            $table->date('effective_date')->nullable()->after('issue_date');
            $table->string('branch_name', 100)->nullable();
            $table->string('currency', 3)->default('PHP');
            $table->string('premium_status', 16)->default('premium_paying'); // premium_paying | fully_paid | premium_holiday | waived
            $table->string('non_forfeiture_status', 40)->nullable();
            $table->string('dividend_option', 40)->nullable();
            $table->unsignedBigInteger('accumulated_dividend_cents')->nullable();
            $table->unsignedBigInteger('net_cash_value_cents')->nullable();
            $table->date('paid_to_date')->nullable();
            $table->unsignedBigInteger('single_premium_cents')->nullable();
            $table->date('values_as_of')->nullable();                      // "Displayed data are as of" on the report
        });

        Schema::create('policy_riders', function (Blueprint $table) {
            $table->id();
            $table->foreignId('policy_id')->constrained()->cascadeOnDelete();
            $table->string('code', 12)->nullable();
            $table->string('description', 80);
            $table->unsignedBigInteger('sum_assured_cents')->nullable();
            $table->string('contract_status', 12)->default('in_force');
            $table->string('premium_status', 16)->default('premium_paying');
            $table->timestamps();
        });

        Schema::create('policy_funds', function (Blueprint $table) {
            $table->id();
            $table->foreignId('policy_id')->constrained()->cascadeOnDelete();
            $table->string('fund_name', 80);
            $table->decimal('unit_balance', 16, 4)->nullable();
            $table->decimal('unit_price', 12, 4)->nullable();
            $table->date('price_date')->nullable();
            $table->unsignedBigInteger('fund_value_cents');
            $table->timestamps();
        });

        Schema::table('policy_beneficiaries', function (Blueprint $table) {
            $table->date('birth_date')->nullable()->after('relationship');
            $table->string('designation', 10)->default('primary');    // primary | secondary
            $table->boolean('irrevocable')->default(false);           // false = revocable
        });

        Schema::table('clients', function (Blueprint $table) {
            $table->string('mailing_line1', 160)->nullable();
            $table->string('mailing_city', 80)->nullable();
            $table->string('mailing_province', 80)->nullable();
            $table->string('mailing_zip', 4)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('clients', fn (Blueprint $t) => $t->dropColumn(['mailing_line1', 'mailing_city', 'mailing_province', 'mailing_zip']));
        Schema::table('policy_beneficiaries', fn (Blueprint $t) => $t->dropColumn(['birth_date', 'designation', 'irrevocable']));
        Schema::dropIfExists('policy_funds');
        Schema::dropIfExists('policy_riders');
        Schema::table('policies', fn (Blueprint $t) => $t->dropColumn(['plan_code', 'effective_date', 'branch_name', 'currency', 'premium_status', 'non_forfeiture_status', 'dividend_option', 'accumulated_dividend_cents', 'net_cash_value_cents', 'paid_to_date', 'single_premium_cents', 'values_as_of']));
    }
};
