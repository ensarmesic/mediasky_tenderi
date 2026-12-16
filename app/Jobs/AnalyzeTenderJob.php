<?php

namespace App\Jobs;

use App\Models\TenderAnalysis;
use App\Services\TenderAi\AiUsage;
use App\Services\TenderAi\TenderAiClient;
use App\Services\TenderAi\TenderAiException;
use App\Services\TenderAi\TenderAnalysisSchema;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;

class AnalyzeTenderJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    /** Analiza se ne ponavlja automatski: svaki pokušaj se naplaćuje. */
    public int $tries = 1;

    public int $timeout = 1800;

    public function __construct(public int $analysisId)
    {
    }

    public function handle(TenderAiClient $ai): void
    {
        $analysis = TenderAnalysis::find($this->analysisId);
        if (!$analysis || $analysis->status !== TenderAnalysis::STATUS_QUEUED) {
            return;
        }

        $analysis->forceFill([
            'status' => TenderAnalysis::STATUS_PROCESSING,
            'started_at' => now(),
            'error_code' => null,
            'error_message' => null,
        ])->save();

        try {
            $result = $ai->analyze($analysis);
            AiUsage::record($result, 'analysis', $analysis->user_id, $analysis->id);
            $data = $result->content;
            $title = trim($data['overview']['title'] ?? '');

            $analysis->forceFill([
                'status' => TenderAnalysis::STATUS_COMPLETED,
                'result' => $data,
                'progress' => [],
                'title' => $title !== '' ? mb_substr($title, 0, 255) : $analysis->title,
                'submission_deadline' => TenderAnalysisSchema::submissionDeadline($data),
                'model' => $result->model,
                'input_tokens' => $analysis->input_tokens + $result->inputTokens,
                'output_tokens' => $analysis->output_tokens + $result->outputTokens,
                'cost_usd' => (float) $analysis->cost_usd + $result->costUsd,
                'completed_at' => now(),
            ])->save();
        } catch (TenderAiException $e) {
            $this->markFailed($analysis, $e->errorCode, $e->userMessage());

            return;
        } catch (\Throwable $e) {
            Log::error('Analiza tendera nije uspjela', ['analysis' => $analysis->id, 'exception' => $e]);
            $this->markFailed($analysis, 'internal', 'Došlo je do neočekivane greške tokom analize. Pokušajte ponovo.');

            return;
        }

        // Obrasci iz TD odmah nakon analize: dokumentacija je još u kešu, pa je izdvajanje višestruko jeftinije.
        if (config('services.anthropic.auto_forms', true)) {
            ExtractFormsJob::run($analysis->fresh(), $ai, $analysis->user_id);
        }
    }

    /** Poziva se i kad radnik prekine posao (timeout, pad procesa). */
    public function failed(?\Throwable $exception): void
    {
        $analysis = TenderAnalysis::find($this->analysisId);
        if ($analysis && $analysis->isBusy()) {
            $this->markFailed($analysis, 'internal', 'Analiza je prekinuta. Pokušajte ponovo.');
        }
    }

    private function markFailed(TenderAnalysis $analysis, string $code, string $message): void
    {
        $analysis->forceFill([
            'status' => TenderAnalysis::STATUS_FAILED,
            'error_code' => $code,
            'error_message' => $message,
            'completed_at' => now(),
        ])->save();
    }
}
