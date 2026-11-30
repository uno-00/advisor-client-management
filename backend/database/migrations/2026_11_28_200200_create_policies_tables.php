<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Policies and everything that hangs off them: beneficiaries, history, premium installments,
 * payments and anticipated-lapse follow-ups. Money is whole centavos.
 * Overdue / partial / lapse risk are derived, never stored (a late premium never changes policy status).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('policies', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            // Owner. Restrict: a client with policies is archived, never hard-deleted.
            $table->foreignId('client_id')->constrained()->restrictOnDelete();
            $table->string('policy_number', 30);
            $table->string('product_name', 80);
            $table->string('product_type', 20);               // life | health | investment_linked | education | other
            $table->string('status', 12)->default('in_force'); // pending | in_force | lapsed | reinstated | surrendered | matured | cancelled | declined
            $table->date('issue_date');
            $table->unsignedBigInteger('premium_cents');      // per installment
            $table->string('mode', 12);                       // monthly | quarterly | semi_annual | annual
            $table->string('payment_method', 20);
            $table->unsignedBigInteger('sum_assured_cents')->nullable();
            $table->string('insured_name', 80);
            $table->string('insured_relationship', 10)->default('self');
            $table->date('insured_birth_date')->nullable();
            $table->timestamps();

            $table->unique(['user_id', 'policy_number']);     // BR-POL-02
            $table->index(['user_id', 'status']);
            $table->index('issue_date');
        });

        Schema::create('policy_beneficiaries', function (Blueprint $table) {
            $table->id();
            $table->foreignId('policy_id')->constrained()->cascadeOnDelete();
            $table->string('name', 80);
            $table->string('relationship', 10);
            $table->unsignedTinyInteger('percent');           // shares total exactly 100 (BR-POL-07)
            $table->timestamps();
        });

        Schema::create('policy_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('policy_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('kind', 12);                       // created | status | edited | document
            $table->string('message', 255);
            $table->string('from_status', 12)->nullable();
            $table->string('to_status', 12)->nullable();
            $table->string('reason', 300)->nullable();        // required for lapsed / surrendered / cancelled
            $table->timestamp('created_at')->useCurrent();

            $table->index(['policy_id', 'created_at']);
        });

        Schema::create('installments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('policy_id')->constrained()->cascadeOnDelete();
            $table->unsignedSmallInteger('installment_no');
            $table->date('due_date');
            $table->unsignedBigInteger('amount_cents');
            $table->boolean('waived')->default(false);
            $table->timestamps();

            $table->unique(['policy_id', 'installment_no']);
            $table->index('due_date');
        });

        Schema::create('payments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('installment_id')->constrained()->cascadeOnDelete();
            $table->date('paid_on');
            $table->unsignedBigInteger('amount_cents');
            $table->string('method', 20);
            $table->string('reference', 60)->nullable();
            // Unverified until the advisor checks the receipt or statement; verified payments can't be deleted.
            $table->timestamp('verified_at')->nullable();
            $table->foreignId('verified_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index('paid_on');
        });

        Schema::create('lapse_follow_ups', function (Blueprint $table) {
            $table->id();
            $table->foreignId('installment_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('channel', 10);                    // call | sms | email | visit
            $table->string('note', 500);
            $table->date('promised_date')->nullable();
            $table->timestamp('created_at')->useCurrent();

            $table->index(['installment_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('lapse_follow_ups');
        Schema::dropIfExists('payments');
        Schema::dropIfExists('installments');
        Schema::dropIfExists('policy_events');
        Schema::dropIfExists('policy_beneficiaries');
        Schema::dropIfExists('policies');
    }
};
