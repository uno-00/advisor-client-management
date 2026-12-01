<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;

/**
 * Empties the book of business for a fresh start (e.g. before importing the real clients): every client and
 * everything that belongs to them, with their stored files. Rows are deleted — no table is dropped or rebuilt
 * (never migrate:fresh / db:wipe). Kept: the advisor's account and sign-in, settings (profile, automation rules,
 * target, plan charges, the mailbox position — so old mail is not read again), email templates, fund prices,
 * backups and the audit log.
 */
final class ClientDataReset
{
    /** Table => what it holds (children before parents). */
    public const TABLES = [
        'client_update_recipients' => 'Client update recipients',
        'client_updates' => 'Client updates (one message to many)',
        'email_replies' => 'Client messages and replies',
        'email_messages' => 'Emails (drafts, approved, sent)',
        'lapse_follow_ups' => 'Lapse follow-ups',
        'payments' => 'Payments',
        'installments' => 'Premium installments',
        'policy_fund_snapshots' => 'Policy fund values',
        'policy_funds' => 'Policy fund allocations',
        'policy_riders' => 'Policy riders',
        'policy_beneficiaries' => 'Policy beneficiaries',
        'policy_events' => 'Policy history',
        'policy_reviews' => 'Policy reviews',
        'policy_deliveries' => 'Policy deliveries',
        'after_sales' => 'After-sales follow-ups',
        'new_business_requirements' => 'New business requirements',
        'new_business_cases' => 'New business cases',
        'opportunities' => 'Pipeline opportunities',
        'appointments' => 'Appointments',
        'tasks' => 'Tasks',
        'documents' => 'Documents and receipts (files too)',
        'policies' => 'Policies',
        'client_notes' => 'Client notes',
        'client_tags' => 'Client tags',
        'dependents' => 'Dependents',
        'clients' => 'Clients and prospects',
        'import_jobs' => 'Import history',
        'activities' => 'Recent activity',
        'automation_logs' => 'Automation history (reminders/greetings prepared)',
        'notifications' => 'Bell notifications',
    ];

    /** Folders of the private disk that hold client files. */
    public const FILE_DIRS = ['documents', 'client-updates'];

    /** @return array<string, int> rows per table (only tables that exist) */
    public function counts(): array
    {
        $out = [];
        foreach (array_keys(self::TABLES) as $t) {
            if (Schema::hasTable($t)) {
                $out[$t] = DB::table($t)->count();
            }
        }

        return $out;
    }

    public function fileCount(): int
    {
        return array_sum(array_map(fn ($d) => count(Storage::disk('local')->allFiles($d)), self::FILE_DIRS));
    }

    /** Deletes the rows, then the files. Returns rows deleted per table and the number of files removed. */
    public function clear(): array
    {
        $deleted = [];
        Schema::withoutForeignKeyConstraints(function () use (&$deleted) {
            DB::transaction(function () use (&$deleted) {
                foreach (array_keys(self::TABLES) as $t) {
                    if (Schema::hasTable($t)) {
                        $deleted[$t] = DB::table($t)->delete();
                    }
                }
            });
        });
        $files = $this->fileCount();
        foreach (self::FILE_DIRS as $d) {
            Storage::disk('local')->deleteDirectory($d);
        }

        return ['rows' => $deleted, 'files' => $files];
    }
}
