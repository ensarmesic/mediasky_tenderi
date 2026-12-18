<?php

namespace App\Jobs;

use App\Models\TenderAnalysis;
use App\Models\TenderDocument;
use App\Services\Offers\TdAnnexes;
use App\Services\TenderAi\AiUsage;
use App\Services\TenderAi\AmendmentDiff;
use App\Services\TenderAi\AnalysisRevision;
use App\Services\TenderAi\DocumentCheck;
use App\Services\TenderAi\ItemCheck;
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
            // Razlike koje je aplikacija primijenila na prethodnu analizu (AnalysisRevision).
            $applied = $data['_revision'] ?? null;
            unset($data['_revision']);
            $data = $this->checkAgainstDocuments($analysis, $data);
            $title = trim($data['overview']['title'] ?? '');

            // Ponovna analiza nakon izmjene TD (ili "Ponovi analizu"): šta se promijenilo, a označene stavke
            // checkliste se prenose na nove stavke istog naziva.
            $previous = $analysis->previous_result;
            $progress = [];
            $revisions = $analysis->revisions ?? [];
            if (is_array($previous) && $previous) {
                $progress = $applied
                    ? AnalysisRevision::remapProgress($analysis->progress ?? [], $applied['map'], $applied['updated'])
                    : AmendmentDiff::remapProgress($analysis->progress ?? [], TenderAnalysisSchema::normalize($previous), $data);
                $since = end($revisions)['at'] ?? null;
                $revisions[] = [
                    'at' => now()->toIso8601String(),
                    'documents' => TenderDocument::where('analysis_id', $analysis->id)->where('role', TenderDocument::ROLE_AMENDMENT)
                        ->when($since, fn ($q) => $q->where('created_at', '>', $since))->pluck('original_name')->all(),
                    'changes' => $applied ? $applied['changes'] : AmendmentDiff::compare($previous, $data),
                ];
            }

            $analysis->forceFill([
                'status' => TenderAnalysis::STATUS_COMPLETED,
                'result' => $data,
                'progress' => $progress,
                'previous_result' => null,
                'revisions' => $revisions ?: null,
                'title' => $title !== '' ? mb_substr($title, 0, 255) : $analysis->title,
                'submission_deadline' => TenderAnalysisSchema::submissionDeadline($data),
                'model' => $result->model,
                'input_tokens' => $analysis->input_tokens + $result->inputTokens,
                'output_tokens' => $analysis->output_tokens + $result->outputTokens,
                'cost_usd' => (float) $analysis->cost_usd + $result->costUsd,
                'completed_at' => now(),
            ])->save();
        } catch (TenderAiException $e) {
            AiUsage::recordFailed($e, 'analysis', $analysis->user_id, $analysis->id);
            $this->markFailed($analysis, $e->errorCode, $e->userMessage());

            return;
        } catch (\Throwable $e) {
            Log::error('Analiza tendera nije uspjela', ['analysis' => $analysis->id, 'exception' => $e]);
            $this->markFailed($analysis, 'internal', 'Došlo je do neočekivane greške tokom analize. Pokušajte ponovo.');

            return;
        }

    }

    /** Provjera količina, roka i priloga prema PDF-u. Analiza je već plaćena, pa je greška u provjeri ne smije oboriti. */
    private function checkAgainstDocuments(TenderAnalysis $analysis, array $data): array
    {
        try {
            $source = app(TdAnnexes::class)->read($analysis->id);

            return ItemCheck::annotate(DocumentCheck::annotate($data, $source['text'], $source['annexes']), $source['price_forms']);
        } catch (\Throwable $e) {
            Log::warning('Provjera analize prema PDF-u nije urađena', ['analysis' => $analysis->id, 'error' => $e->getMessage()]);

            return $data;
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
        // Ako je ovo bila obrada izmjene TD, prethodna analiza ostaje važeća i vidljiva.
        if ($analysis->previous_result) {
            $analysis->forceFill([
                'status' => TenderAnalysis::STATUS_COMPLETED,
                'previous_result' => null,
                'error_code' => 'amendment_failed',
                'error_message' => 'Izmjena nije obrađena: '.$message.' Prethodna analiza je i dalje važeća; pokušajte ponovo sa "Ponovi analizu".',
            ])->save();

            return;
        }
        $analysis->forceFill([
            'status' => TenderAnalysis::STATUS_FAILED,
            'error_code' => $code,
            'error_message' => $message,
            'completed_at' => now(),
        ])->save();
    }
}
