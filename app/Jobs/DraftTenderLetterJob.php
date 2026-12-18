<?php

namespace App\Jobs;

use App\Models\TenderDraft;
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

/** Claude piše nacrt zahtjeva za pojašnjenje ili žalbe na tendersku dokumentaciju. */
class DraftTenderLetterJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 1;

    public int $timeout = 900;

    public function __construct(public int $draftId)
    {
    }

    public function handle(TenderAiClient $ai): void
    {
        $draft = TenderDraft::with('analysis')->find($this->draftId);
        if (!$draft || $draft->status !== 'queued' || !$draft->analysis) {
            return;
        }
        $draft->forceFill(['status' => 'processing'])->save();

        try {
            $result = $ai->draft($draft->analysis, $draft->kind, (string) $draft->instructions, CompanyContext::build());
            AiUsage::record($result, 'draft', $draft->user_id, $draft->analysis_id);
            $draft->forceFill([
                'status' => 'completed',
                'content' => $result->content,
                'input_tokens' => $result->inputTokens,
                'output_tokens' => $result->outputTokens,
                'cost_usd' => $result->costUsd,
            ])->save();
            $draft->analysis->forceFill([
                'input_tokens' => $draft->analysis->input_tokens + $result->inputTokens,
                'output_tokens' => $draft->analysis->output_tokens + $result->outputTokens,
                'cost_usd' => (float) $draft->analysis->cost_usd + $result->costUsd,
            ])->save();
        } catch (TenderAiException $e) {
            AiUsage::recordFailed($e, 'draft', $draft->user_id, $draft->analysis_id);
            $draft->forceFill(['status' => 'failed', 'error_message' => $e->userMessage()])->save();
        } catch (\Throwable $e) {
            Log::error('Nacrt dopisa nije uspio', ['draft' => $draft->id, 'exception' => $e]);
            $draft->forceFill(['status' => 'failed', 'error_message' => 'Došlo je do neočekivane greške. Pokušajte ponovo.'])->save();
        }
    }

    public function failed(?\Throwable $exception): void
    {
        $draft = TenderDraft::find($this->draftId);
        if ($draft && in_array($draft->status, ['queued', 'processing'], true)) {
            $draft->forceFill(['status' => 'failed', 'error_message' => 'Izrada nacrta je prekinuta. Pokušajte ponovo.'])->save();
        }
    }
}
