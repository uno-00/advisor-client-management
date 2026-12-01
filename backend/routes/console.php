<?php

use App\Models\User;
use App\Services\AutomationService;
use App\Services\DatabaseBackup;
use App\Services\FundPriceService;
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

Schedule::command('funds:refresh')->timezone('Asia/Manila')->weekdays()->at('13:00');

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

// Every hour from 06:00 to 21:00 Manila: the first run of the day does the work; later runs only catch up
// (e.g. the computer was off at 6) — repeating never creates anything twice.
Schedule::command('automation:run')->timezone('Asia/Manila')->hourly()->between('6:00', '21:00')->withoutOverlapping();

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
Schedule::command('emails:send-scheduled')->everyMinute()->withoutOverlapping(5);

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

// Once a day while the computer is on: the scheduler checks every hour and backs up when the newest backup is 20+ hours old.
Schedule::command('backup:run --if-older-than=20')->hourly()->withoutOverlapping();

// Every Sunday: prove the newest backup restores (into a temporary database; the real data is not touched).
// A failure is written to the log (backend/storage/logs) so it is noticed.
Schedule::command('backup:verify')->timezone('Asia/Manila')->sundays()->at('12:30')->withoutOverlapping()
    ->onFailure(fn () => logger()->error('Weekly backup check failed: the newest backup did not restore completely. Run "php artisan backup:verify" in the backend folder.'));
