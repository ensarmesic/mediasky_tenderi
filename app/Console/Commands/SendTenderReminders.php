<?php

namespace App\Console\Commands;

use App\Mail\TenderRemindersMail;
use App\Services\Offers\ReminderPlanner;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/** Šalje dnevne podsjetnike e-mailom (pokreće ga scheduler svako jutro). */
class SendTenderReminders extends Command
{
    protected $signature = 'tenders:reminders {--dry-run : Samo prikaži šta bi bilo poslano}';

    protected $description = 'Šalje podsjetnike za rokove tendera i dokumente koji ističu';

    public function handle(ReminderPlanner $planner): int
    {
        $plan = $planner->plan();
        $sent = 0;
        foreach ($plan as $entry) {
            $sentKeys = DB::table('tender_reminders')->whereIn('key', array_column($entry['events'], 'key'))->pluck('key')->all();
            $events = array_values(array_filter($entry['events'], fn ($e) => !in_array($e['key'], $sentKeys, true)));
            if (!$events) {
                continue;
            }
            $this->line(sprintf('%s <%s>: %d podsjetnika', $entry['user']->username, $entry['email'], count($events)));
            foreach ($events as $event) {
                $this->line('  - '.$event['date'].' '.$event['label'].' · '.$event['title']);
            }
            if ($this->option('dry-run')) {
                continue;
            }
            try {
                Mail::to($entry['email'])->send(new TenderRemindersMail($entry['user']->username, $events, (string) config('app.url')));
                DB::table('tender_reminders')->insert(array_map(fn ($e) => ['key' => $e['key'], 'sent_at' => now()], $events));
                $sent++;
            } catch (\Throwable $e) {
                Log::warning('Podsjetnik nije poslan', ['user' => $entry['user']->id, 'error' => $e->getMessage()]);
                $this->error('Slanje nije uspjelo za '.$entry['email'].': '.$e->getMessage());
            }
        }
        $this->info("Poslano e-mailova: {$sent}");

        return self::SUCCESS;
    }
}
