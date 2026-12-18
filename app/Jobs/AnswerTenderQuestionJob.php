<?php

namespace App\Jobs;

use App\Models\TenderQuestion;
use App\Services\TenderAi\AiUsage;
use App\Services\TenderAi\TenderAiClient;
use App\Services\TenderAi\TenderAiException;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;

class AnswerTenderQuestionJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    /** Prethodna pitanja koja Claude dobija kao kontekst razgovora. */
    private const HISTORY_LIMIT = 6;

    public int $tries = 1;

    public int $timeout = 600;

    public function __construct(public int $questionId)
    {
    }

    public function handle(TenderAiClient $ai): void
    {
        $question = TenderQuestion::with('analysis')->find($this->questionId);
        if (!$question || $question->status !== 'queued' || !$question->analysis) {
            return;
        }
        $question->forceFill(['status' => 'processing'])->save();

        $history = TenderQuestion::where('analysis_id', $question->analysis_id)
            ->where('id', '<', $question->id)
            ->where('status', 'completed')
            ->orderByDesc('id')
            ->limit(self::HISTORY_LIMIT)
            ->get()
            ->reverse()
            ->values()
            ->all();

        try {
            $result = $ai->answer($question->analysis, $question, $history);
            AiUsage::record($result, 'question', $question->user_id, $question->analysis_id);
            $question->forceFill([
                'status' => 'completed',
                'answer' => $result->content,
                'input_tokens' => $result->inputTokens,
                'output_tokens' => $result->outputTokens,
                'cost_usd' => $result->costUsd,
            ])->save();
            $question->analysis->forceFill([
                'input_tokens' => $question->analysis->input_tokens + $result->inputTokens,
                'output_tokens' => $question->analysis->output_tokens + $result->outputTokens,
                'cost_usd' => (float) $question->analysis->cost_usd + $result->costUsd,
            ])->save();
        } catch (TenderAiException $e) {
            AiUsage::recordFailed($e, 'question', $question->user_id, $question->analysis_id);
            $question->forceFill(['status' => 'failed', 'error_message' => $e->userMessage()])->save();
        } catch (\Throwable $e) {
            Log::error('Odgovor na pitanje nije uspio', ['question' => $question->id, 'exception' => $e]);
            $question->forceFill(['status' => 'failed', 'error_message' => 'Došlo je do neočekivane greške. Pokušajte ponovo.'])->save();
        }
    }

    public function failed(?\Throwable $exception): void
    {
        $question = TenderQuestion::find($this->questionId);
        if ($question && in_array($question->status, ['queued', 'processing'], true)) {
            $question->forceFill(['status' => 'failed', 'error_message' => 'Obrada pitanja je prekinuta. Pokušajte ponovo.'])->save();
        }
    }
}
