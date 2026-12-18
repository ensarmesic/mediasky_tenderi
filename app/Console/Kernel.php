<?php

namespace App\Console;

use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Foundation\Console\Kernel as ConsoleKernel;

class Kernel extends ConsoleKernel
{
    /**
     * Define the application's command schedule.
     */
    protected function schedule(Schedule $schedule): void
    {
        // Dnevni podsjetnici za rokove tendera i dokumente koji ističu.
        $schedule->command('tenders:reminders')->dailyAt('07:00')->withoutOverlapping();
        // Backup baze svaki dan (zadnjih 30), a uploadovanih dokumenata nedjeljom (zadnja 4).
        $schedule->command('backup:run')->dailyAt('02:00')->withoutOverlapping();
        $schedule->command('backup:run --files')->weeklyOn(0, '03:00')->withoutOverlapping();
    }

    protected function scheduleTimezone(): string
    {
        return config('app.schedule_timezone');
    }

    /**
     * Register the commands for the application.
     */
    protected function commands(): void
    {
        $this->load(__DIR__.'/Commands');

        require base_path('routes/console.php');
    }
}
