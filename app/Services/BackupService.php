<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use ZipArchive;

/**
 * Backup baze (svaki dan) i uploadovanih dokumenata (sedmično) u storage/app/backups.
 * SQLite se kopira konzistentno (VACUUM INTO), MySQL preko mysqldump-a ili, ako ga nema, kao SQL iz PHP-a.
 * Čuva se zadnjih N kopija svake vrste. Folder nije dostupan preko weba.
 */
final class BackupService
{
    public const DIR = 'backups';

    private const NAME = '/^(baza|dokumenti)-\d{8}-\d{6}\.(sqlite\.gz|sql\.gz|zip)$/';

    public function database(int $keep = 30): string
    {
        $disk = Storage::disk('local');
        $disk->makeDirectory(self::DIR);
        $stamp = now()->format('Ymd-His');
        $driver = DB::connection()->getDriverName();

        if ($driver === 'sqlite') {
            $source = (string) config('database.connections.sqlite.database');
            $raw = $disk->path(self::DIR."/baza-{$stamp}.sqlite");
            try {
                // VACUUM INTO pravi konzistentnu kopiju i dok aplikacija radi.
                DB::statement('VACUUM INTO '.DB::getPdo()->quote($raw));
            } catch (\Throwable) {
                if (!is_file($source) || !copy($source, $raw)) {
                    throw new RuntimeException('Kopiranje SQLite baze nije uspjelo.');
                }
            }
            $content = (string) file_get_contents($raw);
            @unlink($raw);
            $name = "baza-{$stamp}.sqlite.gz";
        } else {
            $content = $this->mysqlDump();
            $name = "baza-{$stamp}.sql.gz";
        }

        $disk->put(self::DIR.'/'.$name, gzencode($content, 6));
        $this->prune('baza', $keep);

        return $name;
    }

    /** Uploadovana tenderska dokumentacija, skenirane ponude i dokumenti firme (bez samih backupa). */
    public function files(int $keep = 4): string
    {
        $disk = Storage::disk('local');
        $disk->makeDirectory(self::DIR);
        $name = 'dokumenti-'.now()->format('Ymd-His').'.zip';
        $zip = new ZipArchive();
        if ($zip->open($disk->path(self::DIR.'/'.$name), ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            throw new RuntimeException('ZIP arhiva nije napravljena.');
        }
        $count = 0;
        foreach ($disk->allFiles() as $path) {
            if (!str_starts_with($path, self::DIR.'/') && !str_starts_with(basename($path), '.')) {
                $zip->addFile($disk->path($path), $path);
                $count++;
            }
        }
        // Prazna arhiva se ne zapisuje na disk; napomena osigurava da backup postoji i kad nema dokumenata.
        $zip->addFromString('PROCITAJ.txt', "MediaSky Tenderi - backup dokumenata\nNapravljeno: ".now()->toDateTimeString()."\nBroj dokumenata: {$count}\n");
        $zip->close();
        $this->prune('dokumenti', $keep);

        return $name;
    }

    /** @return list<array{name: string, type: string, size: int, created_at: string}> najnovije prvo */
    public function list(): array
    {
        $disk = Storage::disk('local');
        $items = [];
        foreach ($disk->files(self::DIR) as $path) {
            $name = basename($path);
            if (preg_match(self::NAME, $name, $m)) {
                $items[] = [
                    'name' => $name,
                    'type' => $m[1],
                    'size' => $disk->size($path),
                    'created_at' => date('c', $disk->lastModified($path)),
                ];
            }
        }
        usort($items, fn ($a, $b) => strcmp($b['name'], $a['name']));

        return $items;
    }

    /** Putanja backupa za preuzimanje; null ako ime nije ispravno ili fajl ne postoji. */
    public function path(string $name): ?string
    {
        if (!preg_match(self::NAME, $name) || !Storage::disk('local')->exists(self::DIR.'/'.$name)) {
            return null;
        }

        return Storage::disk('local')->path(self::DIR.'/'.$name);
    }

    private function prune(string $type, int $keep): void
    {
        $old = array_slice(array_values(array_filter($this->list(), fn ($b) => $b['type'] === $type)), max(1, $keep));
        foreach ($old as $backup) {
            Storage::disk('local')->delete(self::DIR.'/'.$backup['name']);
        }
    }

    private function mysqlDump(): string
    {
        $c = config('database.connections.'.config('database.default'));
        $binary = trim((string) @shell_exec(PHP_OS_FAMILY === 'Windows' ? 'where mysqldump 2>NUL' : 'command -v mysqldump 2>/dev/null'));
        if ($binary !== '') {
            // --no-defaults: lični ~/.my.cnf korisnika (npr. red "database=") ne smije oboriti backup.
            $cmd = sprintf('%s --no-defaults --single-transaction --quick --no-tablespaces -h %s -P %s -u %s %s',
                escapeshellarg(strtok($binary, "\r\n")), escapeshellarg((string) $c['host']), escapeshellarg((string) $c['port']),
                escapeshellarg((string) $c['username']), escapeshellarg((string) $c['database']));
            $process = proc_open($cmd, [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, null, ['MYSQL_PWD' => (string) $c['password']] + getenv());
            if (is_resource($process)) {
                $out = stream_get_contents($pipes[1]);
                fclose($pipes[1]);
                fclose($pipes[2]);
                if (proc_close($process) === 0 && $out !== '') {
                    return $out;
                }
            }
        }

        // Rezerva bez mysqldump-a: struktura i podaci kao SQL.
        $pdo = DB::getPdo();
        $sql = "SET FOREIGN_KEY_CHECKS=0;\n";
        foreach (DB::select('SHOW TABLES') as $row) {
            $table = array_values((array) $row)[0];
            $create = array_values((array) DB::selectOne("SHOW CREATE TABLE `{$table}`"))[1];
            $sql .= "DROP TABLE IF EXISTS `{$table}`;\n{$create};\n";
            foreach (DB::table($table)->cursor() as $record) {
                $values = array_map(fn ($v) => $v === null ? 'NULL' : $pdo->quote((string) $v), (array) $record);
                $sql .= "INSERT INTO `{$table}` VALUES (".implode(',', $values).");\n";
            }
        }

        return $sql."SET FOREIGN_KEY_CHECKS=1;\n";
    }
}
