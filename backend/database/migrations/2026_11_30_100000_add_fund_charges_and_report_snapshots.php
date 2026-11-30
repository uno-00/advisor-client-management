<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Monthly charges in the fund value projection (advisor's choice "Option 3 + 4"):
 *  - advisor_settings.plan_charges: an estimated charge per plan, set in Settings (until a client has two reports);
 *  - policy_fund_snapshots: the fund details of every imported Policy Information Report, so the actual monthly
 *    charges can be worked out from two reports of the same policy.
 * Additive only; existing policies with fund details get one snapshot from what is saved now.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('advisor_settings', function (Blueprint $table) {
            $table->json('plan_charges')->nullable();
        });

        Schema::create('policy_fund_snapshots', function (Blueprint $table) {
            $table->id();
            $table->foreignId('policy_id')->constrained()->cascadeOnDelete();
            $table->date('as_of');                                // "Displayed data are as of" on the report
            $table->date('paid_to_date')->nullable();
            $table->unsignedBigInteger('total_value_cents');
            $table->json('funds');                                // [{name, units, unitPrice, valueCents}]
            $table->timestamps();

            $table->unique(['policy_id', 'as_of']);
        });

        // One snapshot for each policy already holding fund details.
        $now = now();
        DB::table('policies')->whereNotNull('values_as_of')->orderBy('id')->get(['id', 'values_as_of', 'paid_to_date'])->each(function ($p) use ($now) {
            $funds = DB::table('policy_funds')->where('policy_id', $p->id)->orderBy('id')->get();
            if ($funds->isEmpty()) {
                return;
            }
            DB::table('policy_fund_snapshots')->insert([
                'policy_id' => $p->id,
                'as_of' => $p->values_as_of,
                'paid_to_date' => $p->paid_to_date,
                'total_value_cents' => (int) $funds->sum('fund_value_cents'),
                'funds' => json_encode($funds->map(fn ($f) => ['name' => $f->fund_name, 'units' => $f->unit_balance !== null ? (float) $f->unit_balance : null, 'unitPrice' => $f->unit_price !== null ? (float) $f->unit_price : null, 'valueCents' => (int) $f->fund_value_cents])->values()),
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('policy_fund_snapshots');
        Schema::table('advisor_settings', fn (Blueprint $t) => $t->dropColumn('plan_charges'));
    }
};
