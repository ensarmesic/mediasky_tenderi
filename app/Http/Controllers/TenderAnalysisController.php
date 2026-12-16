<?php

namespace App\Http\Controllers;

use App\Jobs\AnalyzeTenderJob;
use App\Jobs\AnswerTenderQuestionJob;
use App\Jobs\AssessTenderJob;
use App\Jobs\DraftTenderLetterJob;
use App\Models\TenderDraft;
use App\Models\CompanyDocument;
use App\Models\TenderAnalysis;
use App\Models\TenderDocument;
use App\Models\TenderQuestion;
use App\Models\User;
use App\Services\TenderAi\ClaudeTenderAiClient;
use App\Services\TenderAi\DocumentTextExtractor;
use App\Services\TenderAi\TenderAiClient;
use App\Services\TenderAi\TenderAnalysisSchema;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;

class TenderAnalysisController extends Controller
{
    public const MAX_FILES = 20;
    public const MAX_FILE_BYTES = 50 * 1024 * 1024;
    public const MAX_TOTAL_BYTES = 150 * 1024 * 1024;
    private const ALLOWED_EXTENSIONS = ['pdf', 'docx', 'xlsx', 'txt', 'csv'];
    private const PROGRESS_SECTIONS = ['requirements', 'required_documents', 'risks', 'clarifications'];
    /** Nakon ovoliko sekundi u redu čekanja pretpostavljamo da pozadinski radnik ne radi. */
    private const QUEUE_STALL_SECONDS = 45;

    public function __construct(private readonly DocumentTextExtractor $extractor)
    {
    }

    private function user(Request $request): User
    {
        return $request->attributes->get('user');
    }

    private function findAnalysis(Request $request, int|string $id): TenderAnalysis
    {
        $user = $this->user($request);
        $analysis = TenderAnalysis::with('user')->find($id);
        abort_if(!$analysis || (!$user->is_admin && $analysis->user_id !== $user->id), 404);

        return $analysis;
    }

    private function aiMeta(): array
    {
        return [
            'credentials' => ClaudeTenderAiClient::credentialSource(config('services.anthropic.key')),
            'model' => config('services.anthropic.model'),
            'queue' => config('queue.default'),
        ];
    }

    public function index(Request $request)
    {
        $user = $this->user($request);
        $items = TenderAnalysis::with(['user', 'latestOfferCheck'])->withCount('documents')
            ->when(!$user->is_admin, fn ($q) => $q->where('user_id', $user->id))
            ->orderByDesc('id')
            ->limit(500)
            ->get()
            ->map(fn (TenderAnalysis $a) => $this->withQueueHint($a->toSummary(), $a));

        return response()->json(['items' => $items, 'ai' => $this->aiMeta()]);
    }

    public function overview(Request $request)
    {
        $user = $this->user($request);
        $base = TenderAnalysis::query()->when(!$user->is_admin, fn ($q) => $q->where('user_id', $user->id));

        $upcoming = (clone $base)->with(['user', 'latestOfferCheck'])->withCount('documents')
            ->where('status', TenderAnalysis::STATUS_COMPLETED)
            ->whereDate('submission_deadline', '>=', now()->toDateString())
            ->orderBy('submission_deadline')
            ->limit(6)
            ->get()
            ->map(fn (TenderAnalysis $a) => $a->toSummary());

        $recent = (clone $base)->with(['user', 'latestOfferCheck'])->withCount('documents')
            ->orderByDesc('id')
            ->limit(6)
            ->get()
            ->map(fn (TenderAnalysis $a) => $this->withQueueHint($a->toSummary(), $a));

        $calculator = ['tenders' => 0, 'rows' => 0];
        $payload = DB::table('app_state')->where('user_id', $user->id)->value('payload');
        if ($payload) {
            $state = json_decode($payload, true) ?: [];
            foreach ($state['allTenders'] ?? [] as $tender) {
                $calculator['tenders']++;
                $calculator['rows'] += count($tender['state']['rows'] ?? []);
            }
        }

        return response()->json([
            'counts' => [
                'total' => (clone $base)->count(),
                'completed' => (clone $base)->where('status', TenderAnalysis::STATUS_COMPLETED)->count(),
                'in_progress' => (clone $base)->whereIn('status', [TenderAnalysis::STATUS_QUEUED, TenderAnalysis::STATUS_PROCESSING])->count(),
                'upcoming_deadlines' => (clone $base)->where('status', TenderAnalysis::STATUS_COMPLETED)
                    ->whereDate('submission_deadline', '>=', now()->toDateString())->count(),
            ],
            'pipeline' => $this->pipelineStats($base),
            // Procijenjena Claude potrošnja ovog mjeseca (USD), da se trošak vidi bez odlaska u Console.
            'ai_cost_month' => round(\App\Services\TenderAi\AiUsage::thisMonth($user->is_admin ? null : $user->id), 2),
            // Budžet je zajednički za cijelu aplikaciju, pa ga vidi samo administrator.
            'ai_budget' => $user->is_admin ? \App\Http\Middleware\EnsureAiBudget::budget() : 0,
            'upcoming' => $upcoming,
            'recent' => $recent,
            'documents_attention' => CompanyDocument::all()
                ->filter(fn (CompanyDocument $d) => in_array($d->status(), ['expired', 'expiring'], true))
                ->sortBy(fn (CompanyDocument $d) => $d->usableUntil()?->timestamp ?? 0)
                ->take(6)
                ->map(fn (CompanyDocument $d) => $d->toPublicArray())
                ->values(),
            'calculator' => $calculator,
            'ai' => $this->aiMeta(),
        ]);
    }

    /** Broj tendera po statusu, uspješnost i vrijednost dobijenih ugovora. */
    private function pipelineStats($base): array
    {
        $counts = [];
        foreach (array_keys(TenderAnalysis::PIPELINE) as $status) {
            $counts[$status] = (clone $base)->where('status', TenderAnalysis::STATUS_COMPLETED)->where('pipeline_status', $status)->count();
        }
        $decided = $counts['won'] + $counts['lost'];

        return [
            'counts' => $counts,
            'labels' => TenderAnalysis::PIPELINE,
            'win_rate' => $decided ? round($counts['won'] / $decided * 100) : null,
            'won_value' => round((float) (clone $base)->where('pipeline_status', 'won')->sum('offer_value'), 2),
            'submitted_value' => round((float) (clone $base)->whereIn('pipeline_status', ['submitted', 'won', 'lost'])->sum('offer_value'), 2),
        ];
    }

    public function store(Request $request)
    {
        $user = $this->user($request);
        $files = $request->file('files');
        $files = is_array($files) ? array_values($files) : ($files ? [$files] : []);

        if (!$files) {
            return $this->error('no_files', 'Odaberite barem jedan dokument.', 422);
        }
        if (count($files) > self::MAX_FILES) {
            return $this->error('too_many_files', 'Najviše '.self::MAX_FILES.' dokumenata po analizi.', 422);
        }

        $total = 0;
        foreach ($files as $file) {
            if (!$file instanceof UploadedFile || !$file->isValid()) {
                return $this->error('upload_failed', 'Jedan od dokumenata nije ispravno poslan. Pokušajte ponovo.', 422);
            }
            $name = $file->getClientOriginalName();
            $extension = strtolower($file->getClientOriginalExtension());
            if (in_array($extension, ['doc', 'xls'], true)) {
                return $this->error('legacy_format', "„{$name}” je u starom Office formatu. Sačuvajte ga kao .docx, .xlsx ili PDF.", 422);
            }
            if (!in_array($extension, self::ALLOWED_EXTENSIONS, true)) {
                return $this->error('unsupported_type', "„{$name}” nije podržan. Dozvoljeni su PDF, Word (.docx), Excel (.xlsx), TXT i CSV.", 422);
            }
            if ($file->getSize() > self::MAX_FILE_BYTES) {
                return $this->error('file_too_large', "„{$name}” je veći od 50 MB.", 422);
            }
            if (!$this->hasValidSignature($file, $extension)) {
                return $this->error('invalid_file', "„{$name}” nije ispravan {$extension} dokument.", 422);
            }
            $total += $file->getSize();
        }
        if ($total > self::MAX_TOTAL_BYTES) {
            return $this->error('total_too_large', 'Ukupna veličina dokumenata je veća od 150 MB.', 422);
        }

        $title = trim((string) $request->input('title', ''));
        if ($title === '') {
            $title = pathinfo($files[0]->getClientOriginalName(), PATHINFO_FILENAME);
        }

        $analysis = TenderAnalysis::create([
            'user_id' => $user->id,
            'title' => mb_substr($title, 0, 255),
            'status' => TenderAnalysis::STATUS_QUEUED,
        ]);

        $disk = Storage::disk('local');
        try {
            foreach ($files as $index => $file) {
                $extension = strtolower($file->getClientOriginalExtension());
                $path = $analysis->storageDirectory().'/'.($index + 1).'.'.$extension;
                $disk->putFileAs($analysis->storageDirectory(), $file, basename($path));
                $kind = $extension === 'pdf' ? TenderDocument::KIND_PDF : TenderDocument::KIND_TEXT;
                if ($kind === TenderDocument::KIND_TEXT) {
                    $disk->put($path.'.txt', $this->extractor->extract($disk->path($path), $extension));
                }
                $analysis->documents()->create([
                    'original_name' => mb_substr($file->getClientOriginalName(), 0, 255),
                    'path' => $path,
                    'kind' => $kind,
                    'mime_type' => $extension === 'pdf' ? 'application/pdf' : ($file->getMimeType() ?: 'application/octet-stream'),
                    'size' => $file->getSize(),
                ]);
            }
        } catch (\RuntimeException $e) {
            $this->purge($analysis);
            $name = isset($file) ? $file->getClientOriginalName() : 'Dokument';
            $message = match ($e->getMessage()) {
                'empty_document' => "„{$name}” ne sadrži tekst.",
                'document_too_large' => "„{$name}” sadrži previše teksta.",
                default => "„{$name}” nije moguće pročitati.",
            };

            return $this->error($e->getMessage(), $message, 422);
        }

        AnalyzeTenderJob::dispatch($analysis->id);

        return response()->json(['id' => $analysis->id, 'analysis' => $analysis->fresh(['user'])->loadCount('documents')->toSummary()], 201);
    }

    public function show(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($request, $id);
        $analysis->load(['documents', 'questions.user', 'drafts.user'])->loadCount('documents');

        return response()->json([
            'analysis' => $this->withQueueHint($analysis->toSummary(), $analysis) + [
                'result' => $analysis->result ? TenderAnalysisSchema::normalize($analysis->result) : null,
                'progress' => (object) ($analysis->progress ?? []),
                'model' => $analysis->model,
                'input_tokens' => $analysis->input_tokens,
                'output_tokens' => $analysis->output_tokens,
                'cost_usd' => round((float) $analysis->cost_usd, 4),
                'started_at' => $analysis->started_at?->toIso8601String(),
                'pipeline_note' => $analysis->pipeline_note,
                'assessment' => $analysis->assessment ? TenderAnalysisSchema::normalizeAssessment($analysis->assessment) : null,
                'assessment_status' => $analysis->assessment_status,
                'assessment_error' => $analysis->assessment_error,
                'assessed_at' => $analysis->assessed_at?->toIso8601String(),
            ],
            'drafts' => $analysis->drafts->map(fn (TenderDraft $d) => $d->toPublicArray()),
            'pipeline_labels' => TenderAnalysis::PIPELINE,
            'documents' => $analysis->documents->map(fn (TenderDocument $d) => [
                'id' => $d->id,
                'name' => $d->original_name,
                'kind' => $d->kind,
                'size' => $d->size,
            ]),
            'questions' => $analysis->questions->map(fn (TenderQuestion $q) => $q->toPublicArray()),
            'archive' => $this->archiveMatches($analysis),
            'ai' => $this->aiMeta(),
        ]);
    }

    /** Dokumenti iz arhive firme koji odgovaraju pojedinim uslovima i dokumentima za ponudu. */
    private function archiveMatches(TenderAnalysis $analysis): object
    {
        if ($analysis->status !== TenderAnalysis::STATUS_COMPLETED || !$analysis->result) {
            return (object) [];
        }
        $documents = CompanyDocument::all();
        if ($documents->isEmpty()) {
            return (object) [];
        }
        $result = TenderAnalysisSchema::normalize($analysis->result);
        $matches = [];
        foreach ($result['requirements'] as $index => $requirement) {
            $found = CompanyDocument::matchText($requirement['title'].' '.$requirement['evidence'], $documents);
            if ($found) {
                $matches['requirements.'.$index] = array_map(fn (CompanyDocument $d) => $d->toPublicArray(), $found);
            }
        }
        foreach ($result['required_documents'] as $index => $document) {
            $found = CompanyDocument::matchText($document['name'].' '.$document['description'], $documents);
            if ($found) {
                $matches['required_documents.'.$index] = array_map(fn (CompanyDocument $d) => $d->toPublicArray(), $found);
            }
        }

        return (object) $matches;
    }

    public function update(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($request, $id);
        $title = trim((string) $request->input('title', ''));
        if ($title === '' || mb_strlen($title) > 255) {
            return $this->error('invalid_title', 'Naziv mora imati između 1 i 255 znakova.', 422);
        }
        $analysis->update(['title' => $title]);

        return response()->json(['ok' => true, 'title' => $title]);
    }

    public function destroy(Request $request, int $id, TenderAiClient $ai)
    {
        $analysis = $this->findAnalysis($request, $id);
        if ($analysis->status === TenderAnalysis::STATUS_PROCESSING) {
            return $this->error('analysis_busy', 'Analiza je u toku. Sačekajte da završi pa je obrišite.', 409);
        }
        try {
            $ai->forgetDocuments($analysis);
        } catch (\Throwable $e) {
            Log::info('Dokumenti nisu obrisani sa Anthropic servera', ['analysis' => $analysis->id, 'error' => $e->getMessage()]);
        }
        $this->purge($analysis);

        return response()->json(['ok' => true]);
    }

    public function retry(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($request, $id);
        if ($analysis->isBusy()) {
            return $this->error('analysis_busy', 'Analiza je već u toku.', 409);
        }
        $analysis->forceFill([
            'status' => TenderAnalysis::STATUS_QUEUED,
            'error_code' => null,
            'error_message' => null,
            'started_at' => null,
            'completed_at' => null,
        ])->save();
        AnalyzeTenderJob::dispatch($analysis->id);

        return response()->json(['ok' => true]);
    }

    public function updateProgress(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($request, $id);
        $section = (string) $request->input('section', '');
        $index = filter_var($request->input('index'), FILTER_VALIDATE_INT);
        $result = $analysis->result ?? [];

        if (!in_array($section, self::PROGRESS_SECTIONS, true) || $index === false || !isset($result[$section][$index])) {
            return $this->error('invalid_item', 'Stavka checkliste ne postoji.', 422);
        }
        $note = mb_substr(trim((string) $request->input('note', '')), 0, 2000);
        $done = filter_var($request->input('done', false), FILTER_VALIDATE_BOOL);

        $progress = $analysis->progress ?? [];
        $key = $section.'.'.$index;
        if (!$done && $note === '') {
            unset($progress[$key]);
        } else {
            $progress[$key] = [
                'done' => $done,
                'note' => $note,
                'by' => $this->user($request)->username,
                'at' => now()->toIso8601String(),
            ];
        }
        $analysis->forceFill(['progress' => $progress])->save();

        return response()->json(['ok' => true, 'progress' => (object) $progress]);
    }

    public function ask(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($request, $id);
        if ($analysis->status !== TenderAnalysis::STATUS_COMPLETED) {
            return $this->error('analysis_not_ready', 'Pitanja su dostupna kada analiza završi.', 409);
        }
        $text = trim((string) $request->input('question', ''));
        if (mb_strlen($text) < 3 || mb_strlen($text) > 2000) {
            return $this->error('invalid_question', 'Pitanje mora imati između 3 i 2000 znakova.', 422);
        }
        $pending = $analysis->questions()->whereIn('status', ['queued', 'processing'])->exists();
        if ($pending) {
            return $this->error('question_pending', 'Sačekajte odgovor na prethodno pitanje.', 409);
        }

        $question = $analysis->questions()->create([
            'user_id' => $this->user($request)->id,
            'question' => $text,
            'status' => 'queued',
        ]);
        AnswerTenderQuestionJob::dispatch($question->id);

        return response()->json(['question' => $question->fresh('user')->toPublicArray()], 201);
    }

    public function assess(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($request, $id);
        if ($analysis->status !== TenderAnalysis::STATUS_COMPLETED) {
            return $this->error('analysis_not_ready', 'Procjena je dostupna kada analiza završi.', 409);
        }
        if (in_array($analysis->assessment_status, ['queued', 'processing'], true)) {
            return $this->error('assessment_busy', 'Procjena je već u toku.', 409);
        }
        $analysis->forceFill(['assessment_status' => 'queued', 'assessment_error' => null])->save();
        AssessTenderJob::dispatch($analysis->id);

        return response()->json(['ok' => true]);
    }

    public function createDraft(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($request, $id);
        if ($analysis->status !== TenderAnalysis::STATUS_COMPLETED) {
            return $this->error('analysis_not_ready', 'Nacrti su dostupni kada analiza završi.', 409);
        }
        $kind = (string) $request->input('kind', '');
        if (!isset(TenderDraft::KINDS[$kind])) {
            return $this->error('invalid_kind', 'Nepoznata vrsta dopisa.', 422);
        }
        if ($analysis->drafts()->whereIn('status', ['queued', 'processing'])->exists()) {
            return $this->error('draft_pending', 'Sačekajte da se završi prethodni nacrt.', 409);
        }
        $draft = $analysis->drafts()->create([
            'user_id' => $this->user($request)->id,
            'kind' => $kind,
            'instructions' => mb_substr(trim((string) $request->input('instructions', '')), 0, 3000) ?: null,
            'status' => 'queued',
        ]);
        DraftTenderLetterJob::dispatch($draft->id);

        return response()->json(['draft' => $draft->fresh('user')->toPublicArray()], 201);
    }

    public function drafts(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($request, $id);

        return response()->json(['items' => $analysis->drafts()->with('user')->get()->map(fn (TenderDraft $d) => $d->toPublicArray())]);
    }

    public function updateDraft(Request $request, int $id, int $draftId)
    {
        $analysis = $this->findAnalysis($request, $id);
        $draft = $analysis->drafts()->whereKey($draftId)->firstOrFail();
        if ($draft->status !== 'completed') {
            return $this->error('draft_not_ready', 'Nacrt još nije gotov.', 409);
        }
        $content = (string) $request->input('content', '');
        if (trim($content) === '' || mb_strlen($content) > 100000) {
            return $this->error('invalid_content', 'Tekst nacrta ne smije biti prazan.', 422);
        }
        $draft->update(['content' => $content]);

        return response()->json(['draft' => $draft->fresh('user')->toPublicArray()]);
    }

    public function destroyDraft(Request $request, int $id, int $draftId)
    {
        $analysis = $this->findAnalysis($request, $id);
        $analysis->drafts()->whereKey($draftId)->whereNotIn('status', ['processing'])->delete();

        return response()->json(['ok' => true]);
    }

    public function draftDocx(Request $request, int $id, int $draftId, \App\Services\Offers\OfferDocuments $documents)
    {
        $analysis = $this->findAnalysis($request, $id);
        $draft = $analysis->drafts()->whereKey($draftId)->where('status', 'completed')->firstOrFail();
        $path = tempnam(sys_get_temp_dir(), 'tk_draft_');
        $documents->save($documents->letter((string) $draft->content), $path);
        $name = ($draft->kind === 'appeal' ? 'nacrt-zalbe-' : 'zahtjev-za-pojasnjenje-').\Illuminate\Support\Str::slug(\Illuminate\Support\Str::limit($analysis->title, 50, '')).'.docx';

        return response()->download($path, $name, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ])->deleteFileAfterSend();
    }

    public function updatePipeline(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($request, $id);
        $status = (string) $request->input('pipeline_status', $analysis->pipeline_status);
        if (!isset(TenderAnalysis::PIPELINE[$status])) {
            return $this->error('invalid_status', 'Nepoznat status tendera.', 422);
        }
        $value = $request->input('offer_value');
        if ($value !== null && $value !== '' && (!is_numeric($value) || (float) $value < 0)) {
            return $this->error('invalid_value', 'Vrijednost ponude mora biti pozitivan broj.', 422);
        }
        $analysis->forceFill([
            'pipeline_status' => $status,
            'offer_value' => ($value === null || $value === '') ? null : round((float) $value, 2),
            'pipeline_note' => mb_substr(trim((string) $request->input('pipeline_note', $analysis->pipeline_note ?? '')), 0, 2000) ?: null,
        ])->save();

        return response()->json(['ok' => true, 'analysis' => $analysis->fresh('user')->loadCount('documents')->toSummary()]);
    }

    public function questions(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($request, $id);

        return response()->json([
            'items' => $analysis->questions()->with('user')->get()->map(fn (TenderQuestion $q) => $q->toPublicArray()),
        ]);
    }

    public function document(Request $request, int $id, int $documentId)
    {
        $analysis = $this->findAnalysis($request, $id);
        $document = $analysis->documents()->whereKey($documentId)->firstOrFail();
        abort_unless(Storage::disk('local')->exists($document->path), 404);

        return Storage::disk('local')->download($document->path, $document->original_name, [
            'Content-Type' => $document->mime_type,
        ]);
    }

    /** Stavke predmjera u formatu koji kalkulator koristi za uvoz. */
    public function calculatorImport(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($request, $id);
        $items = $analysis->result ? TenderAnalysisSchema::normalize($analysis->result)['items'] : [];
        $lot = trim((string) $request->query('lot', ''));
        if ($lot !== '') {
            $items = array_values(array_filter($items, fn ($item) => trim((string) ($item['lot'] ?? '')) === $lot));
        }
        if (!$items) {
            return $this->error('no_items', 'Analiza ne sadrži stavke predmjera.', 422);
        }

        $multipleLots = count(array_unique(array_filter(array_map(fn ($i) => trim((string) ($i['lot'] ?? '')), $items)))) > 1;
        $rows = array_map(function (array $item) use ($multipleLots) {
            $code = rtrim(trim((string) ($item['item_code'] ?? '')), '.');
            $description = trim((string) ($item['description'] ?? ''));
            if ($code !== '' && !preg_match('/^\d+(?:\.\d+)*$/', $code)) {
                $description = "[{$code}] {$description}";
                $code = '';
            }
            $category = trim((string) ($item['category'] ?? '')) ?: 'Stavke iz dokumentacije';
            $itemLot = trim((string) ($item['lot'] ?? ''));
            if ($multipleLots && $itemLot !== '') {
                $category = "Lot {$itemLot} – {$category}";
            }

            return [
                'category' => mb_substr($category, 0, 200),
                'itemCode' => $code,
                'description' => $description,
                'description2' => trim((string) ($item['note'] ?? '')),
                'unit' => trim((string) ($item['unit'] ?? '')),
                'qty' => $this->quantity((string) ($item['quantity'] ?? '')),
                'price' => '0',
                'altPrice1' => '', 'altPrice2' => '', 'altPrice3' => '', 'altDescription' => '',
            ];
        }, $items);

        return response()->json([
            'fileName' => $analysis->title,
            'rows' => $rows,
            'altLabels' => null,
            'source' => 'analysis',
            'analysisId' => $analysis->id,
        ]);
    }

    private function quantity(string $value): string
    {
        $parsed = TenderAnalysisSchema::parseQuantity($value);

        return $parsed !== null && (float) $parsed > 0 ? $parsed : '1';
    }

    private function hasValidSignature(UploadedFile $file, string $extension): bool
    {
        $handle = @fopen($file->getRealPath(), 'rb');
        if (!$handle) {
            return false;
        }
        $head = (string) fread($handle, 8);
        fclose($handle);

        return match ($extension) {
            'pdf' => str_starts_with($head, '%PDF-'),
            'docx', 'xlsx' => str_starts_with($head, "PK\x03\x04"),
            default => !str_contains($head, "\0"),
        };
    }

    private function withQueueHint(array $summary, TenderAnalysis $analysis): array
    {
        $summary['queue_stalled'] = $analysis->status === TenderAnalysis::STATUS_QUEUED
            && $analysis->updated_at?->lt(now()->subSeconds(self::QUEUE_STALL_SECONDS));

        return $summary;
    }

    private function purge(TenderAnalysis $analysis): void
    {
        foreach ($analysis->offerChecks()->get() as $check) {
            OfferCheckController::purge($check);
        }
        Storage::disk('local')->deleteDirectory('offer-checks/'.$analysis->id);
        Storage::disk('local')->deleteDirectory($analysis->storageDirectory());
        $analysis->delete();
    }

    private function error(string $code, string $message, int $status)
    {
        return response()->json(['error' => $code, 'message' => $message], $status);
    }
}
