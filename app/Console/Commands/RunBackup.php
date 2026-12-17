<?php

namespace App\Console\Commands;

use App\Services\BackupService;
use Illuminate\Console\Command;

class RunBackup extends Command
{
    protected $signature = 'backup:run {--files : i uploadovani dokumenti (ZIP)} {--keep=30 : koliko kopija baze čuvati}';

    protected $description = 'Backup baze (i po potrebi dokumenata) u storage/app/backups';

    public function handle(BackupService $backups): int
    {
        try {
            $this->info('Baza: '.$backups->database(max(1, (int) $this->option('keep'))));
            if ($this->option('files')) {
                $this->info('Dokumenti: '.$backups->files());
            }
        } catch (\Throwable $e) {
            $this->error('Backup nije uspio: '.$e->getMessage());

            return self::FAILURE;
        }

        return self::SUCCESS;
    }
}
