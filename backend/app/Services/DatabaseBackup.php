<?php

namespace App\Services;

use App\Models\Backup;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;
use Symfony\Component\Process\Process;
use ZipArchive;

/**
 * Full backups of AdvisorDesk: the whole MySQL database (mysqldump) plus the stored files (documents, receipts,
 * signed delivery forms, client update pictures), in one .zip under storage/app/private/backups (never served).
 * A restore always saves a backup of the current data first. Passwords are passed to the MySQL tools through the
 * environment, never on the command line.
 */
class DatabaseBackup
{
    public const DIR = 'backups';

    /** Folders of the private disk that hold uploaded files. */
    private const FILE_DIRS = ['documents', 'client-updates'];

    private function disk()
    {
        return Storage::disk('local');
    }

    private function conn(): array
    {
        return config('database.connections.'.config('database.default'));
    }

    private function tool(string $name): string
    {
        $path = rtrim((string) config('backup.mysql_bin'), '\\/').DIRECTORY_SEPARATOR.$name.(PHP_OS_FAMILY === 'Windows' ? '.exe' : '');
        if (! is_file($path)) {
            throw new RuntimeException("{$name} was not found in ".config('backup.mysql_bin').'. Set MYSQL_BIN_DIR in backend/.env.');
        }

        return $path;
    }

    /** Runs a MySQL client tool with the app's credentials; the password goes in MYSQL_PWD, not the command line. */
    /** Returns the tool's output. No temporary files: on Windows, deleted files can come back (antivirus). */
    private function run(array $args, $input = null): string
    {
        $c = $this->conn();
        $p = new Process($args, null, ['MYSQL_PWD' => (string) $c['password']], $input, 600);
        $p->run();
        if (! $p->isSuccessful()) {
            throw new RuntimeException(trim($p->getErrorOutput()) ?: 'The MySQL tool failed.');
        }

        return $p->getOutput();
    }

    private function connArgs(): array
    {
        $c = $this->conn();

        return ['--host='.$c['host'], '--port='.$c['port'], '--user='.$c['username'], '--default-character-set=utf8mb4'];
    }

    /** Exact row count per table of a database. */
    private function counts(?string $database = null): array
    {
        $database ??= $this->conn()['database'];
        $tables = collect(DB::select('SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ? AND table_type = ? ORDER BY table_name', [$database, 'BASE TABLE']))->pluck('t');

        return $tables->mapWithKeys(fn ($t) => [$t => (int) DB::selectOne("SELECT COUNT(*) AS n FROM `{$database}`.`{$t}`")->n])->all();
    }

    /** Creates a full backup; returns its file name. $label: scheduled | manual | before-restore. */
    public function create(string $label = 'scheduled'): string
    {
        $c = $this->conn();
        $this->disk()->makeDirectory(self::DIR);
        $dir = $this->disk()->path(self::DIR);
        $name = 'advisordesk-'.now('Asia/Manila')->format('Y-m-d-His').($label === 'before-restore' ? '-before-restore' : '').'.zip';
        $zipPath = $dir.DIRECTORY_SEPARATOR.$name;

        $sql = self::canRunTools()
            ? $this->run([$this->tool('mysqldump'), ...$this->connArgs(), '--single-transaction', '--quick', '--no-tablespaces', '--skip-comments', $c['database']])
            : $this->phpDump($c['database']);

        $zip = new ZipArchive;
        if ($zip->open($zipPath, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            throw new RuntimeException('Could not create the backup file.');
        }
        $zip->addFromString('database.sql', $sql);
        $files = 0;
        foreach (self::FILE_DIRS as $d) {
            foreach ($this->disk()->allFiles($d) as $f) {
                $zip->addFile($this->disk()->path($f), 'files/'.$f);
                $files++;
            }
        }
        $zip->addFromString('manifest.json', json_encode([
            'app' => 'AdvisorDesk',
            'createdAt' => now()->toIso8601String(),
            'label' => $label,
            'database' => $c['database'],
            'rows' => $this->counts(),
            'files' => $files,
        ], JSON_PRETTY_PRINT));
        if (! $zip->close()) {
            throw new RuntimeException('Could not write the backup file.');
        }

        $this->prune();
        $this->syncRecords();

        return $name;
    }

    /** @return array<int, array{name: string, size: int, at: int}> newest first */
    public function list(): array
    {
        $dir = $this->disk()->path(self::DIR);

        return collect(glob($dir.DIRECTORY_SEPARATOR.'advisordesk-*.zip') ?: [])
            ->map(fn ($p) => ['name' => basename($p), 'size' => (int) filesize($p), 'at' => (int) filemtime($p)])
            ->sortByDesc(fn ($b) => $b['name'])->values()->all();
    }

    public function latestAgeHours(): ?float
    {
        $latest = $this->list()[0] ?? null;

        return $latest ? (time() - $latest['at']) / 3600 : null;
    }

    /** Keeps the newest backups (config backup.keep); removes older files. */
    private function prune(): void
    {
        foreach (array_slice($this->list(), max(1, (int) config('backup.keep'))) as $old) {
            $this->disk()->delete(self::DIR.'/'.$old['name']);
        }
        // Working files left by an interrupted run (older than an hour).
        foreach (glob($this->disk()->path(self::DIR).DIRECTORY_SEPARATOR.'tmp-*.sql') ?: [] as $tmp) {
            if (filemtime($tmp) < time() - 3600) {
                @unlink($tmp);
            }
        }
    }

    /** Settings → Backups lists the automatic backups too: one record per backup file for each advisor. */
    public function syncRecords(): void
    {
        if (! Schema::hasTable('backups') || ! Schema::hasTable('users')) {
            return; // an empty database (e.g. the check database before a load)
        }
        $files = collect($this->list())->keyBy(fn ($b) => self::DIR.'/'.$b['name']);
        Backup::query()->where('kind', 'scheduled')->get()->each(function (Backup $b) use ($files) {
            if (! $files->has($b->stored_path)) {
                $b->delete();
            }
        });
        foreach (User::query()->pluck('id') as $userId) {
            $have = Backup::query()->where('user_id', $userId)->where('kind', 'scheduled')->pluck('stored_path')->all();
            foreach ($files as $path => $f) {
                if (! in_array($path, $have, true)) {
                    $b = new Backup(['kind' => 'scheduled', 'size_bytes' => $f['size'], 'stored_path' => $path]);
                    $b->user_id = $userId;
                    $b->created_at = date('Y-m-d H:i:s', $f['at']);
                    $b->save();
                }
            }
        }
    }

    private function open(string $name): ZipArchive
    {
        $name = basename($name); // only files in the backups folder
        $path = $this->disk()->path(self::DIR.'/'.$name);
        $zip = new ZipArchive;
        if (! is_file($path) || $zip->open($path) !== true || $zip->locateName('database.sql') === false || $zip->locateName('manifest.json') === false) {
            throw new RuntimeException("{$name} is not an AdvisorDesk backup.");
        }

        return $zip;
    }

    public function manifest(string $name): array
    {
        $zip = $this->open($name);
        $m = json_decode((string) $zip->getFromName('manifest.json'), true) ?: [];
        $zip->close();

        return $m;
    }

    /** Loads a backup's database.sql into $database (always a fresh staging database, never the real one). */
    private function loadSql(ZipArchive $zip, string $database): void
    {
        $this->run([$this->tool('mysql'), ...$this->connArgs(), $database], (string) $zip->getFromName('database.sql'));
    }

    /**
     * A new, uniquely named working database (advisordesk_<purpose>_<time>_<random>). Unique names matter on
     * Windows: InnoDB sometimes cannot delete a dropped table's file (antivirus), and re-using a name would then fail.
     */
    private function newWorkDatabase(string $purpose): string
    {
        $name = (string) config('backup.work_prefix', 'advisordesk_').$purpose.'_'.now()->format('YmdHis').'_'.Str::lower(Str::random(4));
        DB::statement("CREATE DATABASE `{$name}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");

        return $name;
    }

    /** Best effort: a working database that cannot be removed (locked file) is harmless and holds no live data. */
    private function dropWorkDatabase(string $name): void
    {
        if (! str_starts_with($name, (string) config('backup.work_prefix', 'advisordesk_')) || $name === $this->conn()['database']) {
            return; // never the real database
        }
        try {
            DB::statement("DROP DATABASE IF EXISTS `{$name}`");
        } catch (\Throwable) {
            // left behind; nothing live is in it
        }
    }

    /**
     * Whether the MySQL tools can be run. Web hosting (e.g. Hostinger) disables proc_open; then backups are made
     * in PHP instead (config backup.php_dump forces that, e.g. to test it).
     */
    public static function canRunTools(): bool
    {
        return function_exists('proc_open') && ! config('backup.php_dump');
    }

    /**
     * The same kind of SQL file mysqldump makes (DROP + CREATE + INSERT per table), written in PHP from one
     * consistent snapshot of the database. Loads back with phpMyAdmin → Import or the mysql tool.
     */
    private function phpDump(string $database): string
    {
        $pdo = DB::connection()->getPdo();
        $out = '-- AdvisorDesk backup (made in PHP) — '.now()->toIso8601String()."\nSET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS=0;\nSET SQL_MODE='NO_AUTO_VALUE_ON_ZERO';\n";
        DB::statement('SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        DB::beginTransaction(); // one consistent snapshot of every table
        try {
            foreach ($this->tables($database) as $t) {
                $create = array_values((array) DB::selectOne("SHOW CREATE TABLE `{$t}`"))[1];
                $out .= "\nDROP TABLE IF EXISTS `{$t}`;\n{$create};\n";
                $batch = [];
                foreach (DB::table($t)->cursor() as $row) {
                    $batch[] = '('.implode(',', array_map(fn ($v) => $v === null ? 'NULL' : $pdo->quote((string) $v), (array) $row)).')';
                    if (count($batch) === 200) {
                        $out .= "INSERT INTO `{$t}` VALUES ".implode(",\n", $batch).";\n";
                        $batch = [];
                    }
                }
                if ($batch) {
                    $out .= "INSERT INTO `{$t}` VALUES ".implode(",\n", $batch).";\n";
                }
            }
        } finally {
            DB::commit();
        }

        return $out."\nSET FOREIGN_KEY_CHECKS=1;\n";
    }

    private function tables(string $database): array
    {
        return collect(DB::select('SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ? AND table_type = ?', [$database, 'BASE TABLE']))->pluck('t')->all();
    }

    /** Loads a backup into a new staging database and compares every table's rows with the backup's manifest. */
    private function stage(ZipArchive $zip): array
    {
        $expected = (json_decode((string) $zip->getFromName('manifest.json'), true) ?: [])['rows'] ?? [];
        $staging = $this->newWorkDatabase('restore');
        try {
            $this->loadSql($zip, $staging);
            $restored = $this->counts($staging);
        } catch (\Throwable $e) {
            $this->dropWorkDatabase($staging);
            throw $e;
        }
        $mismatches = [];
        foreach ($expected as $table => $n) {
            if (($restored[$table] ?? -1) !== $n) {
                $mismatches[$table] = ['expected' => $n, 'restored' => $restored[$table] ?? -1];
            }
        }

        return ['database' => $staging, 'ok' => $mismatches === [] && $expected !== [], 'tables' => count($expected), 'rows' => array_sum($expected), 'mismatches' => $mismatches];
    }

    /**
     * Proves a backup restores: loads it into a new staging database (the real data is not touched), compares
     * every table's row count with the counts saved in the backup, then removes the staging database.
     *
     * @return array{ok: bool, tables: int, rows: int, mismatches: array<string, array{expected: int, restored: int}>}
     */
    public function verify(string $name): array
    {
        $zip = $this->open($name);
        try {
            $r = $this->stage($zip);
        } finally {
            $zip->close();
        }
        $this->dropWorkDatabase($r['database']);
        unset($r['database']);

        return $r;
    }

    /**
     * Replaces ALL current data with the backup, without dropping a single live table:
     *  1. the backup is loaded into a new staging database and checked row by row against its manifest
     *     (if anything is off, the real data is never touched);
     *  2. a "before-restore" backup of the current data is saved;
     *  3. one atomic RENAME TABLE moves the current tables out and the restored tables in (all or nothing);
     *  4. the stored files are replaced by the backup's files.
     * Returns the safety backup's name, which restores the data as it was before.
     */
    public function restore(string $name): string
    {
        $live = $this->conn()['database'];
        $zip = $this->open($name);
        try {
            $staged = $this->stage($zip);
            if (! $staged['ok']) {
                $this->dropWorkDatabase($staged['database']);
                throw new RuntimeException("{$name} did not load completely, so nothing was changed.");
            }
            $safety = $this->create('before-restore');

            $old = $this->newWorkDatabase('old');
            $incoming = $this->tables($staged['database']);
            $current = $this->tables($live);
            $moves = [];
            foreach (array_intersect($current, $incoming) as $t) {
                $moves[] = "`{$live}`.`{$t}` TO `{$old}`.`{$t}`";
            }
            foreach ($incoming as $t) {
                $moves[] = "`{$staged['database']}`.`{$t}` TO `{$live}`.`{$t}`";
            }
            // Tables that exist now but not in the backup (newer features) stay as they are.
            DB::statement('SET FOREIGN_KEY_CHECKS=0');
            try {
                DB::statement('RENAME TABLE '.implode(', ', $moves));
            } finally {
                DB::statement('SET FOREIGN_KEY_CHECKS=1');
            }
            DB::purge();

            foreach (self::FILE_DIRS as $d) {
                $this->disk()->deleteDirectory($d);
            }
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $entry = $zip->getNameIndex($i);
                if (str_starts_with($entry, 'files/') && ! str_ends_with($entry, '/') && ! str_contains($entry, '..')) {
                    $this->disk()->put(substr($entry, 6), $zip->getFromIndex($i));
                }
            }
        } finally {
            $zip->close();
        }
        $this->dropWorkDatabase($staged['database']);
        $this->dropWorkDatabase($old);
        $this->syncRecords();

        return $safety;
    }
}
