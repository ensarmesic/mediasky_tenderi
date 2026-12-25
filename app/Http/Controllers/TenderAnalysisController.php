<?php

namespace App\Http\Controllers;

use App\Jobs\AnalyzeTenderJob;
use App\Jobs\AnswerTenderQuestionJob;
use App\Jobs\AssessTenderJob;
use App\Jobs\DraftTenderLetterJob;
use App\Jobs\ReadOpeningJob;
use App\Models\TenderDraft;
use App\Models\CalculatorTender;
use App\Models\CompanyDocument;
use App\Models\CompanyReference;
use App\Models\TenderAnalysis;
use App\Models\TenderDocument;
use App\Models\TenderQuestion;
use App\Models\User;
use App\Services\TenderAi\ClaudeTenderAiClient;
use App\Services\TenderAi\DocumentTextExtractor;
use App\Services\TenderAi\TenderAiClient;
use App\Services\TenderAi\OpeningRecordSchema;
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
    /** Veći PDF-ovi su skenirani i ne porede se s Wordom. */
    private const MAX_PAIR_BYTES = 20 * 1024 * 1024;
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

    /** Tenderi su zajednički: svaki prijavljeni korisnik vidi svaku analizu i radi na njoj. */
    private function findAnalysis(int|string $id): TenderAnalysis
    {
        return TenderAnalysis::with('user')->findOrFail($id);
    }

    /** Brisanje je trajno, pa ga smije samo onaj ko je napravio analizu ili administrator. */
    private function canDelete(Request $request, TenderAnalysis $analysis): bool
    {
        $user = $this->user($request);

        return $user->is_admin || $analysis->user_id === $user->id;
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
        $items = TenderAnalysis::with(['user', 'latestOfferCheck'])->withCount('documents')
            ->orderByDesc('id')
            ->limit(500)
            ->get()
            ->map(fn (TenderAnalysis $a) => $this->withQueueHint($a->toSummary(), $a));

        return response()->json(['items' => $items, 'ai' => $this->aiMeta()]);
    }

    public function overview(Request $request)
    {
        $user = $this->user($request);
        $base = TenderAnalysis::query();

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

        $calculator = ['tenders' => CalculatorTender::count(), 'rows' => (int) CalculatorTender::sum('rows_count')];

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

    /** Dokument koji se spremao kad je izvlačenje teksta palo (za poruku korisniku). */
    private ?UploadedFile $failedFile = null;

    /** @return list<UploadedFile|mixed> */
    private function uploadedFiles(Request $request): array
    {
        $files = $request->file('files');

        return is_array($files) ? array_values($files) : ($files ? [$files] : []);
    }

    /** Provjera tipa, veličine i potpisa uploadovanih dokumenata; null znači da je sve u redu. */
    private function validateUploads(array $files)
    {
        if (!$files) {
            return $this->error('no_files', 'Odaberite barem jedan dokument.', 422);
        }
        if (count($files) > self::MAX_FILES) {
            return $this->error('too_many_files', 'Najviše '.self::MAX_FILES.' dokumenata odjednom.', 422);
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

        return null;
    }

    /**
     * Sprema dokumente uz analizu (Word/Excel se pretvaraju u tekst). Baca RuntimeException kad dokument nije čitljiv.
     *
     * @return list<TenderDocument>
     */
    private function storeDocuments(TenderAnalysis $analysis, array $files, string $role, string $prefix = ''): array
    {
        $disk = Storage::disk('local');
        $saved = [];
        foreach ($files as $index => $file) {
            $this->failedFile = $file;
            $extension = strtolower($file->getClientOriginalExtension());
            $basename = $prefix.($index + 1).'.'.$extension;
            $path = $analysis->storageDirectory().'/'.$basename;
            $disk->putFileAs($analysis->storageDirectory(), $file, $basename);
            $kind = $extension === 'pdf' ? TenderDocument::KIND_PDF : TenderDocument::KIND_TEXT;
            if ($kind === TenderDocument::KIND_TEXT) {
                $disk->put($path.'.txt', $this->extractor->extract($disk->path($path), $extension));
            }
            $saved[] = TenderDocument::create([
                'analysis_id' => $analysis->id,
                'original_name' => mb_substr($file->getClientOriginalName(), 0, 255),
                'path' => $path,
                'kind' => $kind,
                'mime_type' => $extension === 'pdf' ? 'application/pdf' : ($file->getMimeType() ?: 'application/octet-stream'),
                'size' => $file->getSize(),
                'role' => $role,
            ]);
        }
        $this->failedFile = null;

        return $role === TenderDocument::ROLE_OPENING ? $saved : $this->pairPdfVersions($saved);
    }

    /**
     * Isti dokument poslan i kao Word i kao PDF: analizira se jednom (Word), a PDF postaje njegova verzija za
     * popunjavanje priloga. Bez toga bi se isti uslovi i stavke čitali i platili dvaput.
     *
     * @param  list<TenderDocument>  $saved
     * @return list<TenderDocument>
     */
    private function pairPdfVersions(array $saved): array
    {
        $disk = Storage::disk('local');
        $words = array_filter($saved, fn (TenderDocument $d) => $d->isWord());
        foreach ($words as $word) {
            foreach ($saved as $key => $document) {
                if (!$document->isPdf() || $document->size > self::MAX_PAIR_BYTES) {
                    continue;
                }
                try {
                    $result = app(\App\Services\Offers\PdfVersion::class)->compare((string) $disk->get($word->path.'.txt'), $disk->path($document->path));
                } catch (\Throwable) {
                    continue; // skeniran ili zaštićen PDF ostaje zaseban dokument
                }
                if (\App\Services\Offers\PdfVersion::isSameDocument($result)) {
                    $disk->move($document->path, $word->pdfVersionPath());
                    $document->delete();
                    unset($saved[$key]);
                    break;
                }
            }
        }

        return array_values($saved);
    }

    private function unreadableMessage(\RuntimeException $e, ?UploadedFile $file): string
    {
        $name = $file ? $file->getClientOriginalName() : 'Dokument';

        return match ($e->getMessage()) {
            'empty_document' => "„{$name}” ne sadrži tekst.",
            'document_too_large' => "„{$name}” sadrži previše teksta.",
            default => "„{$name}” nije moguće pročitati.",
        };
    }

    /**
     * Izmjena ili pojašnjenje TD: dokumenti se dodaju analizi i Claude ponovo analizira cijelu dokumentaciju
     * (izmjene imaju prednost). Prethodni rezultat se čuva za poređenje i kao rezerva ako obrada ne uspije.
     */
    public function amend(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($id);
        if ($analysis->status !== TenderAnalysis::STATUS_COMPLETED || !$analysis->result) {
            return $this->error('analysis_not_ready', 'Izmjena se može dodati samo završenoj analizi.', 409);
        }
        $files = $this->uploadedFiles($request);
        if ($error = $this->validateUploads($files)) {
            return $error;
        }

        try {
            $this->storeDocuments($analysis, $files, TenderDocument::ROLE_AMENDMENT, 'izmjena-'.now()->format('YmdHis').'-');
        } catch (\RuntimeException $e) {
            return $this->error($e->getMessage(), $this->unreadableMessage($e, $this->failedFile), 422);
        }

        $analysis->forceFill([
            'previous_result' => $analysis->result,
            'status' => TenderAnalysis::STATUS_QUEUED,
            'error_code' => null,
            'error_message' => null,
            'started_at' => null,
        ])->save();
        AnalyzeTenderJob::dispatch($analysis->id);

        return response()->json(['ok' => true]);
    }

    /** Zapisnik o otvaranju ponuda: zamjenjuje raniji zapisnik i pokreće čitanje. */
    public function storeOpening(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($id);
        if ($analysis->status !== TenderAnalysis::STATUS_COMPLETED) {
            return $this->error('analysis_not_ready', 'Zapisnik se može dodati kad je analiza završena.', 409);
        }
        if (in_array($analysis->opening_status, ['queued', 'processing'], true)) {
            return $this->error('opening_busy', 'Zapisnik se već čita.', 409);
        }
        $files = $this->uploadedFiles($request);
        if ($error = $this->validateUploads($files)) {
            return $error;
        }
        $this->deleteOpeningDocuments($analysis);
        try {
            $this->storeDocuments($analysis, $files, TenderDocument::ROLE_OPENING, 'zapisnik-'.now()->format('YmdHis').'-');
        } catch (\RuntimeException $e) {
            return $this->error($e->getMessage(), $this->unreadableMessage($e, $this->failedFile), 422);
        }
        $analysis->forceFill(['opening_status' => 'queued', 'opening_error' => null])->save();
        ReadOpeningJob::dispatch($analysis->id, $this->user($request)->id);

        return response()->json(['ok' => true]);
    }

    public function destroyOpening(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($id);
        if ($analysis->opening_status === 'processing') {
            return $this->error('opening_busy', 'Zapisnik se upravo čita.', 409);
        }
        $this->deleteOpeningDocuments($analysis);
        $analysis->forceFill(['opening_record' => null, 'opening_status' => null, 'opening_error' => null])->save();

        return response()->json(['ok' => true]);
    }

    private function deleteOpeningDocuments(TenderAnalysis $analysis): void
    {
        foreach ($analysis->openingDocuments()->get() as $document) {
            Storage::disk('local')->delete([$document->path, $document->path.'.txt']);
            $document->delete();
        }
    }

    /**
     * Konkurenti iz zapisnika o otvaranju: na koliko tendera su se javili, koliko puta su imali najnižu cijenu
     * i za koliko su u prosjeku bili iznad ili ispod naše ponude.
     */
    public function competitors(Request $request)
    {
        $analyses = TenderAnalysis::whereNotNull('opening_record')->get();

        $stats = [];
        $ourLots = 0;
        $ourWins = 0;
        foreach ($analyses as $analysis) {
            foreach ($analysis->opening_record['lots'] ?? [] as $lot) {
                if ($lot['our_rank'] !== null) {
                    $ourLots++;
                    $ourWins += $lot['our_rank'] === 1 ? 1 : 0;
                }
                foreach ($lot['bidders'] as $bidder) {
                    if ($bidder['ours']) {
                        continue;
                    }
                    $key = OpeningRecordSchema::nameKey($bidder['name']);
                    if ($key === '') {
                        continue;
                    }
                    $s = $stats[$key] ??= ['name' => $bidder['name'], 'tenders' => [], 'lowest' => 0, 'vs_ours' => [], 'last' => ''];
                    $s['tenders'][$analysis->id] = $analysis->title;
                    $s['lowest'] += $bidder['rank'] === 1 ? 1 : 0;
                    if ($bidder['price'] !== null && $lot['our_price']) {
                        $s['vs_ours'][] = ($bidder['price'] / $lot['our_price'] - 1) * 100;
                    }
                    $s['last'] = max($s['last'], (string) ($analysis->opening_record['opening_date'] ?? '') ?: $analysis->updated_at->toDateString());
                    $stats[$key] = $s;
                }
            }
        }

        $items = array_map(fn ($s) => [
            'name' => $s['name'],
            'tenders' => count($s['tenders']),
            'lowest' => $s['lowest'],
            'avg_vs_ours_pct' => $s['vs_ours'] ? round(array_sum($s['vs_ours']) / count($s['vs_ours']), 1) : null,
            'last' => $s['last'],
        ], array_values($stats));
        usort($items, fn ($a, $b) => [$b['tenders'], $b['lowest']] <=> [$a['tenders'], $a['lowest']]);

        return response()->json([
            'competitors' => array_slice($items, 0, 50),
            'our' => ['lots' => $ourLots, 'lowest' => $ourWins],
            'tenders' => $analyses->count(),
        ]);
    }

    public function store(Request $request)
    {
        $user = $this->user($request);
        $files = $this->uploadedFiles($request);
        if ($error = $this->validateUploads($files)) {
            return $error;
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

        try {
            $this->storeDocuments($analysis, $files, TenderDocument::ROLE_TD);
        } catch (\RuntimeException $e) {
            $this->purge($analysis);

            return $this->error($e->getMessage(), $this->unreadableMessage($e, $this->failedFile), 422);
        }

        AnalyzeTenderJob::dispatch($analysis->id);

        return response()->json(['id' => $analysis->id, 'analysis' => $analysis->fresh(['user'])->loadCount('documents')->toSummary()], 201);
    }

    public function show(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($id);
        $analysis->load(['documents', 'questions.user', 'drafts.user'])->loadCount('documents');

        return response()->json([
            'analysis' => $this->withQueueHint($analysis->toSummary(), $analysis) + [
                'result' => $analysis->result ? TenderAnalysisSchema::normalize($analysis->result) : null,
                'progress' => (object) ($analysis->progress ?? []),
                'can_delete' => $this->canDelete($request, $analysis),
                'model' => $analysis->model,
                'input_tokens' => $analysis->input_tokens,
                'output_tokens' => $analysis->output_tokens,
                'cost_usd' => round((float) $analysis->cost_usd, 4),
                'amending' => $analysis->previous_result !== null,
                'opening_record' => $analysis->opening_record,
                'opening_status' => $analysis->opening_status,
                'opening_error' => $analysis->opening_error,
                'opening_documents' => $analysis->openingDocuments()->get()->map(fn (TenderDocument $d) => ['id' => $d->id, 'name' => $d->original_name, 'size' => $d->size])->values(),
                'revisions' => array_reverse($analysis->revisions ?? []),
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
                'role' => $d->role,
                'created_at' => $d->created_at?->toIso8601String(),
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
        $analysis = $this->findAnalysis($id);
        $title = trim((string) $request->input('title', ''));
        if ($title === '' || mb_strlen($title) > 255) {
            return $this->error('invalid_title', 'Naziv mora imati između 1 i 255 znakova.', 422);
        }
        $analysis->update(['title' => $title]);

        return response()->json(['ok' => true, 'title' => $title]);
    }

    public function destroy(Request $request, int $id, TenderAiClient $ai)
    {
        $analysis = $this->findAnalysis($id);
        if (!$this->canDelete($request, $analysis)) {
            return $this->error('forbidden', 'Analizu može obrisati samo korisnik koji ju je napravio ili administrator.', 403);
        }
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
        $analysis = $this->findAnalysis($id);
        if ($analysis->isBusy()) {
            return $this->error('analysis_busy', 'Analiza je već u toku.', 409);
        }
        $analysis->forceFill([
            // Ponovljena završena analiza: stari rezultat služi za poređenje i za prenos označenih stavki.
            'previous_result' => $analysis->status === TenderAnalysis::STATUS_COMPLETED && $analysis->result ? $analysis->result : null,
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
        $analysis = $this->findAnalysis($id);
        $section = (string) $request->input('section', '');
        $index = filter_var($request->input('index'), FILTER_VALIDATE_INT);
        $result = $analysis->result ?? [];

        if (!in_array($section, self::PROGRESS_SECTIONS, true) || $index === false || !isset($result[$section][$index])) {
            return $this->error('invalid_item', 'Stavka checkliste ne postoji.', 422);
        }
        $key = $section.'.'.$index;
        $entry = ($analysis->progress ?? [])[$key] ?? [];

        $note = $request->has('note') ? mb_substr(trim((string) $request->input('note', '')), 0, 2000) : (string) ($entry['note'] ?? '');
        $done = $request->has('done') ? filter_var($request->input('done', false), FILTER_VALIDATE_BOOL) : (bool) ($entry['done'] ?? false);
        // Zaduženje: ko prikuplja stavku i do kada.
        $assignee = $request->has('assignee_id') ? $request->input('assignee_id') : ($entry['assignee_id'] ?? null);
        $assignee = $assignee === null || $assignee === '' ? null : filter_var($assignee, FILTER_VALIDATE_INT);
        if ($assignee === false || ($assignee !== null && !User::where('id', $assignee)->where('is_active', true)->exists())) {
            return $this->error('invalid_assignee', 'Odabrani korisnik ne postoji ili nije aktivan.', 422);
        }
        $due = $request->has('due') ? trim((string) $request->input('due', '')) : (string) ($entry['due'] ?? '');
        if ($due !== '' && !TenderAnalysisSchema::isIsoDate($due)) {
            return $this->error('invalid_due', 'Rok zaduženja nije ispravan datum.', 422);
        }

        $empty = !$done && $note === '' && $assignee === null && $due === '';
        $new = [
            'done' => $done,
            'note' => $note,
            'assignee_id' => $assignee,
            'due' => $due ?: null,
            'by' => $this->user($request)->username,
            'at' => now()->toIso8601String(),
        ];
        // Na istom tenderu radi više ljudi: mijenja se samo ova stavka u najnovijem stanju, pod zaključanim redom.
        $progress = DB::transaction(function () use ($analysis, $key, $empty, $new) {
            $fresh = TenderAnalysis::whereKey($analysis->id)->lockForUpdate()->firstOrFail();
            $progress = $fresh->progress ?? [];
            if ($empty) {
                unset($progress[$key]);
            } else {
                $progress[$key] = $new;
            }
            $fresh->forceFill(['progress' => $progress])->save();

            return $progress;
        });

        return response()->json(['ok' => true, 'progress' => (object) $progress]);
    }

    public function ask(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($id);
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
        $analysis = $this->findAnalysis($id);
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
        $analysis = $this->findAnalysis($id);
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
        $analysis = $this->findAnalysis($id);

        return response()->json(['items' => $analysis->drafts()->with('user')->get()->map(fn (TenderDraft $d) => $d->toPublicArray())]);
    }

    public function updateDraft(Request $request, int $id, int $draftId)
    {
        $analysis = $this->findAnalysis($id);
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
        $analysis = $this->findAnalysis($id);
        $analysis->drafts()->whereKey($draftId)->whereNotIn('status', ['processing'])->delete();

        return response()->json(['ok' => true]);
    }

    public function draftDocx(Request $request, int $id, int $draftId, \App\Services\Offers\OfferDocuments $documents)
    {
        $analysis = $this->findAnalysis($id);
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
        $analysis = $this->findAnalysis($id);
        $status = (string) $request->input('pipeline_status', $analysis->pipeline_status);
        if (!isset(TenderAnalysis::PIPELINE[$status])) {
            return $this->error('invalid_status', 'Nepoznat status tendera.', 422);
        }
        $value = $request->input('offer_value');
        if ($value !== null && $value !== '' && (!is_numeric($value) || (float) $value < 0)) {
            return $this->error('invalid_value', 'Vrijednost ponude mora biti pozitivan broj.', 422);
        }
        $wasWon = $analysis->pipeline_status === 'won';
        $analysis->forceFill([
            'pipeline_status' => $status,
            'offer_value' => ($value === null || $value === '') ? null : round((float) $value, 2),
            'pipeline_note' => mb_substr(trim((string) $request->input('pipeline_note', $analysis->pipeline_note ?? '')), 0, 2000) ?: null,
        ])->save();

        // Dobijen tender postaje referenca firme (jednom po tenderu); datume i potvrdu korisnik dopuni nakon izvršenja.
        $reference = null;
        if ($status === 'won' && !$wasWon && !CompanyReference::where('analysis_id', $analysis->id)->exists()) {
            $reference = $this->referenceFromAnalysis($analysis);
        }

        return response()->json([
            'ok' => true,
            'analysis' => $analysis->fresh('user')->loadCount('documents')->toSummary(),
            'reference_created' => $reference?->id,
        ]);
    }

    private function referenceFromAnalysis(TenderAnalysis $analysis): CompanyReference
    {
        $overview = TenderAnalysisSchema::normalize($analysis->result ?? [])['overview'];
        $type = mb_strtolower($overview['procurement_type'].' '.$overview['subject']);
        $contractType = str_contains($type, 'uslug') ? 'services' : (str_contains($type, 'rob') ? 'goods' : 'works');
        $number = trim($overview['procurement_number']);

        return CompanyReference::create([
            'analysis_id' => $analysis->id,
            'client' => mb_substr($overview['contracting_authority'] ?: 'Ugovorni organ', 0, 255),
            'subject' => mb_substr($overview['title'] ?: $analysis->title, 0, 255),
            'contract_type' => $contractType,
            'value' => $analysis->offer_value,
            'value_includes_vat' => false,
            'location' => mb_substr($overview['delivery_location'], 0, 255) ?: null,
            'description' => 'Ugovor dobijen na tenderu'.($number !== '' ? ' '.$number : '').'. Nakon izvršenja dopunite datume i priložite potvrdu o urednom izvršenju.',
        ]);
    }

    public function questions(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($id);

        return response()->json([
            'items' => $analysis->questions()->with('user')->get()->map(fn (TenderQuestion $q) => $q->toPublicArray()),
        ]);
    }

    public function document(Request $request, int $id, int $documentId)
    {
        $analysis = $this->findAnalysis($id);
        $document = TenderDocument::where('analysis_id', $analysis->id)->whereKey($documentId)->firstOrFail();
        abort_unless(Storage::disk('local')->exists($document->path), 404);

        return Storage::disk('local')->download($document->path, $document->original_name, [
            'Content-Type' => $document->mime_type,
        ]);
    }

    /**
     * Stavke predmjera u formatu koji kalkulator koristi za uvoz. Kod nabavke po lotovima svaka stavka nosi broj
     * lota, a "lots" spisak lotova: svaki lot je zasebna ponuda, pa kalkulator od njega pravi zaseban tender.
     */
    public function calculatorImport(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($id);
        $result = TenderAnalysisSchema::normalize($analysis->result ?? []);
        $lotNumber = fn (string $lot) => trim(preg_replace('/^lot[\s.\-]*/iu', '', $lot) ?? '');
        $items = array_map(fn ($item) => ['lot' => $lotNumber($item['lot'])] + $item, $result['items']);
        $multipleLots = count(array_unique(array_filter(array_column($items, 'lot'), fn ($lot) => $lot !== ''))) > 1;

        $lot = $lotNumber((string) $request->query('lot', ''));
        if ($lot !== '') {
            $items = array_values(array_filter($items, fn ($item) => $item['lot'] === $lot));
        }
        if (!$items) {
            return $this->error('no_items', 'Analiza ne sadrži stavke predmjera.', 422);
        }

        $names = [];
        foreach ($result['overview']['lots'] as $info) {
            $names[$lotNumber($info['number'])] = $info['name'];
        }
        $lots = [];
        $rows = array_map(function (array $item) use ($multipleLots, $names, &$lots) {
            $code = rtrim(trim($item['item_code']), '.');
            $description = trim($item['description']);
            if ($code !== '' && !preg_match('/^\d+(?:\.\d+)*$/', $code)) {
                $description = "[{$code}] {$description}";
                $code = '';
            }
            if ($multipleLots) {
                $lots[$item['lot']] ??= ['lot' => $item['lot'], 'name' => $names[$item['lot']] ?? ''];
            }

            return [
                'lot' => $multipleLots ? $item['lot'] : '',
                'category' => mb_substr(trim($item['category']) ?: 'Stavke iz dokumentacije', 0, 200),
                'itemCode' => $code,
                'description' => $description,
                'description2' => trim($item['note']),
                'unit' => trim($item['unit']),
                'qty' => $this->quantity($item['quantity']),
                'price' => '0',
                'altPrice1' => '', 'altPrice2' => '', 'altPrice3' => '', 'altDescription' => '',
            ];
        }, $items);

        return response()->json([
            'fileName' => $analysis->title,
            'rows' => $rows,
            'lots' => array_values($lots),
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
