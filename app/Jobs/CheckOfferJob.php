<?php

namespace App\Jobs;

use App\Models\OfferCheck;
use App\Services\Offers\CompanyContext;
use App\Services\TenderAi\OfferCheckSchema;
use App\Services\TenderAi\AiUsage;
use App\Services\TenderAi\TenderAiClient;
use App\Services\TenderAi\TenderAiException;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;

/** Claude završna kontrola skenirane ponude prije predaje. */
class CheckOfferJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 1;

    public int $timeout = 1800;

    public function __construct(public int $checkId)
    {
    }

    public function handle(TenderAiClient $ai): void
    {
        $check = OfferCheck::with('analysis')->find($this->checkId);
        if (!$check || $check->status !== OfferCheck::STATUS_QUEUED || !$check->analysis) {
            return;
        }
        $check->forceFill(['status' => OfferCheck::STATUS_PROCESSING, 'error_message' => null, 'started_at' => now()])->save();

        try {
            $context = OfferCheckSchema::context($check->analysis, CompanyContext::build(), (string) $check->note);
            $result = $ai->checkOffer($check, $context);
            AiUsage::record($result, 'offer_check', $check->user_id, $check->analysis_id);

            $check->forceFill([
                'status' => OfferCheck::STATUS_COMPLETED,
                'result' => $result->content,
                'model' => $result->model,
                'input_tokens' => $result->inputTokens,
                'output_tokens' => $result->outputTokens,
                'cost_usd' => $result->costUsd,
                'completed_at' => now(),
            ])->save();

            // Trošak provjere ulazi i u ukupni AI trošak tendera.
            $analysis = $check->analysis;
            $analysis->forceFill([
                'input_tokens' => $analysis->input_tokens + $result->inputTokens,
                'output_tokens' => $analysis->output_tokens + $result->outputTokens,
                'cost_usd' => (float) $analysis->cost_usd + $result->costUsd,
            ])->save();
        } catch (TenderAiException $e) {
            AiUsage::recordFailed($e, 'offer_check', $check->user_id, $check->analysis_id);
            $this->markFailed($check, $e->userMessage());
        } catch (\Throwable $e) {
            Log::error('Provjera ponude nije uspjela', ['check' => $check->id, 'exception' => $e]);
            $this->markFailed($check, 'Došlo je do neočekivane greške. Pokušajte ponovo.');
        }
    }

    public function failed(?\Throwable $exception): void
    {
        $check = OfferCheck::find($this->checkId);
        if ($check && $check->isBusy()) {
            $this->markFailed($check, 'Provjera je prekinuta. Pokušajte ponovo.');
        }
    }

    private function markFailed(OfferCheck $check, string $message): void
    {
        $check->forceFill(['status' => OfferCheck::STATUS_FAILED, 'error_message' => $message])->save();
    }
}
