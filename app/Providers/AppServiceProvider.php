<?php

namespace App\Providers;

use App\Services\TenderAi\ClaudeTenderAiClient;
use App\Services\TenderAi\TenderAiClient;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        $this->app->bind(TenderAiClient::class, fn () => new ClaudeTenderAiClient(config('services.anthropic', [])));
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        //
    }
}
