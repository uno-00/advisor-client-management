<?php

use App\Models\EmailReply;
use App\Models\User;
use App\Services\AuditLogger;
use App\Services\AutomationService;
use App\Services\ClientDataReset;
use App\Services\DatabaseBackup;
use App\Services\FundPriceService;
use App\Services\ReplyService;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Daily PRULink Peso Fund prices (posted by Pru Life UK by noon of the next working day). Runs when the Laravel
// scheduler is active (php artisan schedule:work); the app also refreshes them on its own every few hours when used.
Artisan::command('funds:refresh', function (FundPriceService $prices) {
    $saved = $prices->refresh();
    $overview = $prices->overview();
    $overview['ok'] ? $this->info("Saved {$saved} PRULink Peso Fund prices.") : $this->error($overview['message']);
})->purpose('Fetch the latest PRULink Peso Fund prices');

// ---- Automation: reminder and greeting drafts (approval needed), tasks, scheduled sends ----

Artisan::command('automation:run', function () {
    foreach (AutomationService::runForAll() as $advisor => $s) {
        $this->line($s['paused']
            ? "{$advisor}: automation is paused — nothing done."
            : "{$advisor}: {$s['drafts']} drafts, {$s['tasks']} tasks, {$s['sent']} scheduled emails sent, {$s['cancelled']} reminders cancelled (paid).");
        foreach ($s['notes'] as $n) {
            $this->warn("  {$n}");
        }
    }
})->purpose('Prepare the day\'s reminder/greeting drafts and tasks, and send approved scheduled emails');

// Approved emails go out at the date and time you chose: checked every minute (paused automation → nothing is sent).
Artisan::command('emails:send-scheduled', function () {
    foreach (User::query()->where('is_active', true)->get() as $u) {
        $r = (new AutomationService($u))->sendDueEmails();
        if ($r['sent'] || $r['notes']) {
            $this->line("{$u->email}: {$r['sent']} sent");
            foreach ($r['notes'] as $n) {
                $this->warn("  {$n}");
            }
        }
    }
})->purpose('Send approved emails whose scheduled date and time has come');

// Clients' replies to emails sent from AdvisorDesk, read from the mailbox (read-only).
Artisan::command('emails:fetch-replies', function () {
    foreach (ReplyService::fetchForAll() as $advisor => $r) {
        if ($r['started']) {
            $this->line("{$advisor}: started watching the inbox (older mail is not read).");
        } elseif ($r['error']) {
            $this->warn("{$advisor}: {$r['error']}");
        } elseif ($r['looked']) {
            $this->line("{$advisor}: {$r['looked']} new messages looked at, {$r['saved']} replies saved.");
        }
    }
})->purpose('Read new client replies (to emails sent from AdvisorDesk) from the mailbox');

// One-off repair: replies saved before the timezone fix kept the sender's local time as UTC (8 hours late for
// Philippine senders). A reply can never be received after it was saved, so only those rows are corrected.
Artisan::command('replies:fix-times {--hours=8}', function () {
    $fixed = 0;
    foreach (EmailReply::query()->whereColumn('received_at', '>', 'created_at')->get() as $r) {
        $t = $r->received_at->copy()->subHours((int) $this->option('hours'));
        $r->received_at = $t->greaterThan($r->created_at) ? $r->created_at : $t;
        $r->save();
        $fixed++;
    }
    $this->info("Corrected {$fixed} reply times.");
})->purpose('Correct reply times saved before the timezone fix');

// ---- Full backups (database + stored files) in backend/storage/app/private/backups ----

Artisan::command('backup:run {--if-older-than= : Only back up when the newest backup is older than this many hours}', function (DatabaseBackup $backups) {
    $hours = $this->option('if-older-than');
    $age = $backups->latestAgeHours();
    if ($hours !== null && $age !== null && $age < (float) $hours) {
        $this->line(sprintf('The newest backup is %.1f hours old; nothing to do.', $age));

        return;
    }
    $name = $backups->create('scheduled');
    $this->info("Backup saved: {$name}");
})->purpose('Back up the AdvisorDesk database and stored files');

Artisan::command('backup:list', function (DatabaseBackup $backups) {
    $backups->syncRecords();
    $rows = array_map(fn ($b, $i) => [$i + 1, $b['name'], Carbon::createFromTimestamp($b['at'], 'Asia/Manila')->format('Y-m-d H:i'), round($b['size'] / 1024).' KB'], $backups->list(), array_keys($backups->list()));
    $rows ? $this->table(['#', 'Backup', 'Made', 'Size'], $rows) : $this->warn('No backups yet. Run: php artisan backup:run');
})->purpose('List the AdvisorDesk backups');

Artisan::command('backup:verify {file? : Backup file name (default: the newest)}', function (DatabaseBackup $backups) {
    $name = $this->argument('file') ?: ($backups->list()[0]['name'] ?? null);
    if (! $name) {
        $this->error('No backups yet.');

        return 1;
    }
    $r = $backups->verify($name);
    if ($r['ok']) {
        $this->info("OK: {$name} restores completely ({$r['tables']} tables, {$r['rows']} rows).");

        return 0;
    }
    $this->error("{$name} did not restore completely:");
    foreach ($r['mismatches'] as $t => $m) {
        $this->line("  {$t}: expected {$m['expected']} rows, restored {$m['restored']}");
    }

    return 1;
})->purpose('Prove a backup restores (loads it into a temporary database; the real data is not touched)');

Artisan::command('backup:restore {file? : Backup file name} {--force : Do not ask for confirmation}', function (DatabaseBackup $backups) {
    $list = $backups->list();
    if (! $list) {
        $this->error('No backups yet.');

        return 1;
    }
    $name = $this->argument('file');
    if (! $name) {
        $this->table(['#', 'Backup', 'Made', 'Size'], array_map(fn ($b, $i) => [$i + 1, $b['name'], Carbon::createFromTimestamp($b['at'], 'Asia/Manila')->format('Y-m-d H:i'), round($b['size'] / 1024).' KB'], $list, array_keys($list)));
        $pick = (int) $this->ask('Which backup do you want to restore? Type its number');
        $name = $list[$pick - 1]['name'] ?? null;
        if (! $name) {
            $this->error('No backup with that number.');

            return 1;
        }
    }
    $m = $backups->manifest($name);
    $this->warn("Restoring {$name} (made ".($m['createdAt'] ?? '?').') replaces ALL current AdvisorDesk data and files with that backup.');
    $this->line('A backup of the current data is saved first, so you can go back.');
    if (! $this->option('force') && $this->ask('Type RESTORE to continue') !== 'RESTORE') {
        $this->line('Cancelled. Nothing was changed.');

        return 1;
    }
    $safety = $backups->restore($name);
    $this->info("Restored {$name}. Your data from before the restore is saved as {$safety}.");

    return 0;
})->purpose('Restore a backup (asks first; saves the current data before restoring)');

Artisan::command('data:clear-clients {--force : Do not ask for confirmation}', function (ClientDataReset $reset, DatabaseBackup $backups, AuditLogger $audit) {
    if (User::count() !== 1) {
        $this->error('This is for a single-advisor AdvisorDesk. Nothing was changed.');

        return 1;
    }
    $counts = $reset->counts();
    $this->warn('This deletes EVERY client and everything that belongs to them:');
    $this->table(['What', 'Rows'], array_map(fn ($t) => [ClientDataReset::TABLES[$t], $counts[$t]], array_keys($counts)));
    $this->line('Stored files (documents, receipts, signed forms, update pictures): '.$reset->fileCount());
    $this->line('Kept: your account and password, settings, email templates, fund prices, backups and the audit log.');
    if (array_sum($counts) === 0 && $reset->fileCount() === 0) {
        $this->info('There is nothing to delete.');

        return 0;
    }
    if (! $this->option('force') && $this->ask('Type DELETE to continue') !== 'DELETE') {
        $this->line('Cancelled. Nothing was changed.');

        return 1;
    }
    $this->line('Saving a backup first…');
    $backup = $backups->create('manual');
    $this->info("Backup saved: {$backup}");
    $done = $reset->clear();
    $audit->log('Cleared all client data', 'Backup '.$backup, User::first());
    $this->info(sprintf('Done: %d rows and %d files deleted. Your account and settings are unchanged.', array_sum($done['rows']), $done['files']));

    return 0;
})->purpose('Delete all clients and their data (for a fresh start); a backup is saved first');

// ---- Schedule ----
// Every job runs INSIDE the scheduler process (Schedule::call + Artisan::call), not as a separate process
// (Schedule::command): web hosting such as Hostinger disables proc_open, which separate processes need.
// The cron job runs "php artisan schedule:run" every minute.
$job = function (string $command): Closure {
    return function () use ($command) {
        $code = Artisan::call($command);
        $out = trim(Artisan::output());
        if ($code !== 0) {
            logger()->error("Scheduled job failed: {$command}", ['output' => mb_substr($out, 0, 2000)]);
        }

        return $code === 0;
    };
};

// Approved emails go out at the date and time chosen (checked every minute).
Schedule::call($job('emails:send-scheduled'))->name('emails:send-scheduled')->everyMinute()->withoutOverlapping(5);

// Clients' replies: every minute (the open app also checks every ~20 seconds).
Schedule::call($job('emails:fetch-replies'))->name('emails:fetch-replies')->everyMinute()->withoutOverlapping(5);

// Automation every hour 06:00–21:00 Manila: the first run of the day does the work; later runs only catch up.
Schedule::call($job('automation:run'))->name('automation:run')->timezone('Asia/Manila')->hourly()->between('6:00', '21:00')->withoutOverlapping(30);

// PRULink Peso Fund prices, weekdays after Pru Life UK posts them.
Schedule::call($job('funds:refresh'))->name('funds:refresh')->timezone('Asia/Manila')->weekdays()->at('13:00');

// A full backup once a day (checked hourly; backs up when the newest backup is 20+ hours old).
Schedule::call($job('backup:run --if-older-than=20'))->name('backup:run')->hourly()->withoutOverlapping(30);

// Every Sunday: prove the newest backup restores. Needs the MySQL tools (not available on web hosting, where
// Hostinger's own backups are used for restores), so it only runs where separate processes are allowed.
Schedule::call($job('backup:verify'))->name('backup:verify')->timezone('Asia/Manila')->sundays()->at('12:30')
    ->when(fn () => function_exists('proc_open'))->withoutOverlapping(60);
