<?php

namespace App\Jobs;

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

/** Claude izdvaja obrasce ugovornog organa iz tenderske dokumentacije kao šablone za popunjavanje. */
class ExtractFormsJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 1;

    public int $timeout = 1200;

    public function __construct(public int $analysisId, public int $userId)
    {
    }

    public function handle(TenderAiClient $ai): void
    {
        $analysis = TenderAnalysis::find($this->analysisId);
        if (!$analysis || $analysis->forms_status !== 'queued') {
            return;
        }
        self::run($analysis, $ai, $this->userId);
    }

    /** Izdvaja obrasce i sprema rezultat; greška se upisuje u forms_status i ne baca se dalje. */
    public static function run(TenderAnalysis $analysis, TenderAiClient $ai, ?int $userId): void
    {
        $analysis->forceFill(['forms_status' => 'processing', 'forms_error' => null])->save();

        try {
            $result = $ai->extractForms($analysis);
            AiUsage::record($result, 'forms', $userId, $analysis->id);
            $analysis->forceFill([
                'form_templates' => $result->content,
                'forms_status' => 'completed',
                'forms_extracted_at' => now(),
                'input_tokens' => $analysis->input_tokens + $result->inputTokens,
                'output_tokens' => $analysis->output_tokens + $result->outputTokens,
                'cost_usd' => (float) $analysis->cost_usd + $result->costUsd,
            ])->save();
        } catch (TenderAiException $e) {
            $analysis->forceFill(['forms_status' => 'failed', 'forms_error' => $e->userMessage()])->save();
        } catch (\Throwable $e) {
            Log::error('Izdvajanje obrazaca nije uspjelo', ['analysis' => $analysis->id, 'exception' => $e]);
            $analysis->forceFill(['forms_status' => 'failed', 'forms_error' => 'Došlo je do neočekivane greške. Pokušajte ponovo.'])->save();
        }
    }

    public function failed(?\Throwable $exception): void
    {
        $analysis = TenderAnalysis::find($this->analysisId);
        if ($analysis && in_array($analysis->forms_status, ['queued', 'processing'], true)) {
            $analysis->forceFill(['forms_status' => 'failed', 'forms_error' => 'Izdvajanje je prekinuto. Pokušajte ponovo.'])->save();
        }
    }
}
