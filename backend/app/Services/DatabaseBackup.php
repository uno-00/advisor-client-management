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
    private function run(array $args, $input = null): void
    {
        $c = $this->conn();
        $p = new Process($args, null, ['MYSQL_PWD' => (string) $c['password']], $input, 600);
        $p->run();
        if (! $p->isSuccessful()) {
            throw new RuntimeException(trim($p->getErrorOutput()) ?: 'The MySQL tool failed.');
        }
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
        $sql = $dir.DIRECTORY_SEPARATOR.'tmp-'.Str::uuid().'.sql';
        $name = 'advisordesk-'.now('Asia/Manila')->format('Y-m-d-His').($label === 'before-restore' ? '-before-restore' : '').'.zip';
        $zipPath = $dir.DIRECTORY_SEPARATOR.$name;

        try {
            $this->run([$this->tool('mysqldump'), ...$this->connArgs(), '--single-transaction', '--quick', '--no-tablespaces', '--skip-comments', '--result-file='.$sql, $c['database']]);

            $zip = new ZipArchive;
            if ($zip->open($zipPath, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
                throw new RuntimeException('Could not create the backup file.');
            }
            $zip->addFile($sql, 'database.sql');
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
            $zip->close();
        } finally {
            @unlink($sql);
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

    /** Loads a backup's database.sql into $database (the real one for a restore, the check database for verify). */
    private function loadSql(ZipArchive $zip, string $database): void
    {
        $tmp = $this->disk()->path(self::DIR).DIRECTORY_SEPARATOR.'tmp-'.Str::uuid().'.sql';
        file_put_contents($tmp, $zip->getStream('database.sql'));
        $in = fopen($tmp, 'rb');
        try {
            $this->run([$this->tool('mysql'), ...$this->connArgs(), $database], $in);
        } finally {
            fclose($in);
            @unlink($tmp);
        }
    }

    /**
     * Replaces ALL current data with the backup. Saves a "before-restore" backup of the current data first,
     * so a restore can itself be undone. Returns that safety backup's name.
     */
    public function restore(string $name): string
    {
        $zip = $this->open($name);
        $safety = $this->create('before-restore');

        $this->loadSql($zip, $this->conn()['database']);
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
        $zip->close();
        $this->syncRecords();

        return $safety;
    }

    /**
     * Proves a backup restores: loads it into the scratch check database (never the real one), compares every
     * table's row count with the counts saved in the backup, then empties the check database again.
     *
     * @return array{ok: bool, tables: int, rows: int, mismatches: array<string, array{expected: int, restored: int}>}
     */
    public function verify(string $name): array
    {
        $check = (string) config('backup.check_database');
        if ($check === '' || $check === $this->conn()['database']) {
            throw new RuntimeException('The check database must be a separate database.');
        }
        $zip = $this->open($name);
        $expected = (json_decode((string) $zip->getFromName('manifest.json'), true) ?: [])['rows'] ?? [];
        $this->dropTables($check);
        try {
            $this->loadSql($zip, $check);
            $restored = $this->counts($check);
        } finally {
            $zip->close();
            $this->dropTables($check);
        }
        $mismatches = [];
        foreach ($expected as $table => $n) {
            if (($restored[$table] ?? -1) !== $n) {
                $mismatches[$table] = ['expected' => $n, 'restored' => $restored[$table] ?? -1];
            }
        }

        return ['ok' => $mismatches === [] && $expected !== [], 'tables' => count($expected), 'rows' => array_sum($expected), 'mismatches' => $mismatches];
    }

    private function dropTables(string $database): void
    {
        $tables = collect(DB::select('SELECT table_name AS t FROM information_schema.tables WHERE table_schema = ?', [$database]))->pluck('t');
        if ($tables->isEmpty()) {
            return;
        }
        DB::statement('SET FOREIGN_KEY_CHECKS=0');
        try {
            foreach ($tables as $t) {
                DB::statement("DROP TABLE IF EXISTS `{$database}`.`{$t}`");
            }
        } finally {
            DB::statement('SET FOREIGN_KEY_CHECKS=1');
        }
    }
}
