<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Servicing changes (2026-12-02, the advisor's list):
 *  - After Sales: a Status Stage (initial email → outstanding requirement → pending → completed) replaces the due date;
 *    "Service request" becomes "Policy Delivery", and Policy Delivery records move into After Sales (their signed
 *    acknowledgements move to the policy's documents).
 *  - Policy Review becomes Appointments/Meetings/Consultation: appointments get a status (scheduled, done, rescheduled,
 *    cancelled, no-show) and the policy reviews are copied in as "Policy Review" appointments.
 *  - Profile: a Calendly scheduling link to put in emails.
 * The old policy_deliveries and policy_reviews rows are copied, never deleted.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('after_sales', function (Blueprint $t) {
            $t->string('stage', 24)->default('initial_email')->after('status'); // initial_email | outstanding_requirement | pending | completed
            $t->date('due_date')->nullable()->change();
        });
        DB::table('after_sales')->where('status', 'done')->update(['stage' => 'completed']);
        DB::table('after_sales')->where('status', 'open')->update(['stage' => 'pending']);
        DB::table('after_sales')->where('type', 'service_request')->update(['type' => 'policy_delivery']);

        // "signed_acknowledgement" is 22 characters: the column was 20, so MySQL refused it. Widened (no data changes).
        Schema::table('documents', function (Blueprint $t) {
            $t->string('category', 30)->change();
        });

        $now = now();
        $deliveryStage = ['for_delivery' => 'initial_email', 'scheduled' => 'pending', 'delivered' => 'outstanding_requirement', 'signed_returned' => 'completed'];
        $methods = ['in_person' => 'in person', 'courier' => 'by courier', 'email' => 'by email'];
        $deliveries = DB::table('policy_deliveries')->join('policies', 'policies.id', '=', 'policy_deliveries.policy_id')
            ->select('policy_deliveries.*', 'policies.user_id', 'policies.client_id')->get();
        foreach ($deliveries as $d) {
            $stage = $deliveryStage[$d->status] ?? 'initial_email';
            $notes = array_filter([
                $d->scheduled_date && $d->status === 'scheduled' ? 'Delivery scheduled '.$d->scheduled_date.' ('.($methods[$d->method] ?? $d->method).').' : null,
                $d->delivered_date ? 'Delivered '.$d->delivered_date.'.' : null,
                $d->status === 'delivered' ? 'Waiting for the signed acknowledgement.' : null,
                $d->notes,
            ]);
            DB::table('after_sales')->insert([
                'user_id' => $d->user_id, 'client_id' => $d->client_id, 'policy_id' => $d->policy_id, 'type' => 'policy_delivery',
                'status' => $stage === 'completed' ? 'done' : 'open', 'stage' => $stage, 'due_date' => null,
                'completed_date' => $stage === 'completed' ? ($d->delivered_date ?? $now->toDateString()) : null,
                'notes' => $notes ? mb_substr(implode(' ', $notes), 0, 500) : null, 'created_at' => $d->created_at ?? $now, 'updated_at' => $now,
            ]);
            DB::table('documents')->where('documentable_type', 'App\\Models\\PolicyDelivery')->where('documentable_id', $d->id)
                ->update(['documentable_type' => 'App\\Models\\Policy', 'documentable_id' => $d->policy_id, 'category' => 'signed_acknowledgement']);
        }

        Schema::table('appointments', function (Blueprint $t) {
            $t->string('status', 12)->default('scheduled')->after('detail'); // scheduled | done | rescheduled | cancelled | no_show
        });
        DB::table('appointments')->whereNotNull('completed_at')->update(['status' => 'done']);

        $reviews = DB::table('policy_reviews')->join('policies', 'policies.id', '=', 'policy_reviews.policy_id')
            ->select('policy_reviews.*', 'policies.user_id', 'policies.client_id', 'policies.policy_number')->get();
        foreach ($reviews as $r) {
            $status = ['completed' => 'done', 'skipped' => 'cancelled'][$r->status] ?? 'scheduled';
            $detail = trim(implode(' · ', array_filter([$r->outcome, $r->notes])));
            DB::table('appointments')->insert([
                'user_id' => $r->user_id, 'client_id' => $r->client_id, 'contact_name' => null, 'type' => 'Policy Review',
                'title' => mb_substr('Policy review · '.$r->policy_number, 0, 160), 'date' => $r->scheduled_date ?? $r->due_date, 'time' => null,
                'detail' => $detail !== '' ? mb_substr($detail, 0, 300) : null, 'status' => $status,
                'completed_at' => $status === 'scheduled' ? null : ($r->completed_date ?? $now), 'created_at' => $r->created_at ?? $now, 'updated_at' => $now,
            ]);
        }

        Schema::table('users', function (Blueprint $t) {
            $t->string('calendly_url', 255)->nullable()->after('license_no');
        });
    }

    public function down(): void
    {
        Schema::table('users', fn (Blueprint $t) => $t->dropColumn('calendly_url'));
        DB::table('appointments')->where('type', 'Policy Review')->where('title', 'like', 'Policy review · %')->delete();
        Schema::table('appointments', fn (Blueprint $t) => $t->dropColumn('status'));
        DB::table('documents')->where('documentable_type', 'App\\Models\\Policy')->where('category', 'signed_acknowledgement')->update(['category' => 'other']);
        DB::table('after_sales')->where('type', 'policy_delivery')->whereNull('due_date')->delete();
        DB::table('after_sales')->where('type', 'policy_delivery')->update(['type' => 'service_request']);
        DB::table('after_sales')->whereNull('due_date')->update(['due_date' => DB::raw('DATE(created_at)')]);
        Schema::table('after_sales', function (Blueprint $t) {
            $t->dropColumn('stage');
            $t->date('due_date')->nullable(false)->change();
        });
    }
};
