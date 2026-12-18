<?php

namespace App\Jobs;

use App\Models\CompanyProfile;
use App\Models\TenderAnalysis;
use App\Services\TenderAi\AiUsage;
use App\Services\TenderAi\TenderAiClient;
use App\Services\TenderAi\TenderAiException;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;

/** Claude čita zapisnik o otvaranju ponuda: ponuđači, cijene i naše mjesto. */
class ReadOpeningJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 1;

    public int $timeout = 600;

    public function __construct(public int $analysisId, public int $userId)
    {
    }

    public function handle(TenderAiClient $ai): void
    {
        $analysis = TenderAnalysis::find($this->analysisId);
        if (!$analysis || $analysis->opening_status !== 'queued') {
            return;
        }
        $analysis->forceFill(['opening_status' => 'processing', 'opening_error' => null])->save();

        try {
            $result = $ai->readOpening($analysis, CompanyProfile::current()->values());
            AiUsage::record($result, 'opening', $this->userId, $analysis->id);
            $analysis->forceFill([
                'opening_record' => $result->content + ['read_at' => now()->toIso8601String()],
                'opening_status' => 'completed',
                'input_tokens' => $analysis->input_tokens + $result->inputTokens,
                'output_tokens' => $analysis->output_tokens + $result->outputTokens,
                'cost_usd' => (float) $analysis->cost_usd + $result->costUsd,
            ])->save();
        } catch (TenderAiException $e) {
            AiUsage::recordFailed($e, 'opening', $this->userId, $analysis->id);
            $analysis->forceFill(['opening_status' => 'failed', 'opening_error' => $e->userMessage()])->save();
        } catch (\Throwable $e) {
            Log::error('Zapisnik o otvaranju nije pročitan', ['analysis' => $analysis->id, 'exception' => $e]);
            $analysis->forceFill(['opening_status' => 'failed', 'opening_error' => 'Došlo je do neočekivane greške. Pokušajte ponovo.'])->save();
        }
    }

    public function failed(?\Throwable $exception): void
    {
        $analysis = TenderAnalysis::find($this->analysisId);
        if ($analysis && in_array($analysis->opening_status, ['queued', 'processing'], true)) {
            $analysis->forceFill(['opening_status' => 'failed', 'opening_error' => 'Čitanje zapisnika je prekinuto. Pokušajte ponovo.'])->save();
        }
    }
}
