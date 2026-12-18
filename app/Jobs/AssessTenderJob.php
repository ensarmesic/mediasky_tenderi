<?php

namespace App\Jobs;

use App\Models\TenderAnalysis;
use App\Services\Offers\CompanyContext;
use App\Services\TenderAi\AiUsage;
use App\Services\TenderAi\TenderAiClient;
use App\Services\TenderAi\TenderAiException;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;

/** Claude procjena: ispunjava li firma uslove i isplati li se učestvovati. */
class AssessTenderJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 1;

    public int $timeout = 900;

    public function __construct(public int $analysisId)
    {
    }

    public function handle(TenderAiClient $ai): void
    {
        $analysis = TenderAnalysis::find($this->analysisId);
        if (!$analysis || $analysis->assessment_status !== 'queued') {
            return;
        }
        $analysis->forceFill(['assessment_status' => 'processing', 'assessment_error' => null])->save();

        try {
            $result = $ai->assess($analysis, CompanyContext::build());
            AiUsage::record($result, 'assessment', $analysis->user_id, $analysis->id);
            $analysis->forceFill([
                'assessment' => $result->content,
                'assessment_status' => 'completed',
                'assessed_at' => now(),
                'input_tokens' => $analysis->input_tokens + $result->inputTokens,
                'output_tokens' => $analysis->output_tokens + $result->outputTokens,
                'cost_usd' => (float) $analysis->cost_usd + $result->costUsd,
            ])->save();
        } catch (TenderAiException $e) {
            AiUsage::recordFailed($e, 'assessment', $analysis->user_id, $analysis->id);
            $analysis->forceFill(['assessment_status' => 'failed', 'assessment_error' => $e->userMessage()])->save();
        } catch (\Throwable $e) {
            Log::error('Procjena tendera nije uspjela', ['analysis' => $analysis->id, 'exception' => $e]);
            $analysis->forceFill(['assessment_status' => 'failed', 'assessment_error' => 'Došlo je do neočekivane greške. Pokušajte ponovo.'])->save();
        }
    }

    public function failed(?\Throwable $exception): void
    {
        $analysis = TenderAnalysis::find($this->analysisId);
        if ($analysis && in_array($analysis->assessment_status, ['queued', 'processing'], true)) {
            $analysis->forceFill(['assessment_status' => 'failed', 'assessment_error' => 'Procjena je prekinuta. Pokušajte ponovo.'])->save();
        }
    }
}
