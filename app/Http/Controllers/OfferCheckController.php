<?php

namespace App\Http\Controllers;

use App\Jobs\CheckOfferJob;
use App\Models\OfferCheck;
use App\Models\OfferCheckFile;
use App\Models\TenderAnalysis;
use App\Models\User;
use App\Services\TenderAi\TenderAiClient;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;

/** Provjera sklopljene i skenirane ponude za jedan tender. */
class OfferCheckController extends Controller
{
    public const MAX_FILES = 10;

    public const MAX_FILE_BYTES = 100 * 1024 * 1024;

    public const MAX_TOTAL_BYTES = 200 * 1024 * 1024;

    /** Claude čita najviše 600 PDF stranica u jednom zahtjevu. */
    public const MAX_PAGES = 600;

    public function index(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($request, $id);
        $checks = $analysis->offerChecks()->with(['files', 'user'])->limit(20)->get();

        return response()->json(['checks' => $checks->map(fn (OfferCheck $c) => $c->toSummary())->values()]);
    }

    public function store(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($request, $id);
        if ($analysis->status !== TenderAnalysis::STATUS_COMPLETED) {
            return $this->error('analysis_not_ready', 'Provjera ponude je moguća tek kad je analiza tendera završena.', 409);
        }
        if ($analysis->offerChecks()->whereIn('status', [OfferCheck::STATUS_QUEUED, OfferCheck::STATUS_PROCESSING])->exists()) {
            return $this->error('check_busy', 'Provjera ponude je već u toku. Sačekajte da završi.', 409);
        }

        $files = $request->file('files');
        $files = is_array($files) ? array_values($files) : ($files ? [$files] : []);
        if (!$files) {
            return $this->error('no_files', 'Odaberite skeniranu ponudu (PDF).', 422);
        }
        if (count($files) > self::MAX_FILES) {
            return $this->error('too_many_files', 'Najviše '.self::MAX_FILES.' PDF dokumenata po provjeri.', 422);
        }

        $total = 0;
        $pages = 0;
        $pageCounts = [];
        foreach ($files as $index => $file) {
            if (!$file instanceof UploadedFile || !$file->isValid()) {
                return $this->error('upload_failed', 'Dokument nije ispravno poslan. Ako je sken velik, provjerite ograničenje za upload na serveru.', 422);
            }
            $name = $file->getClientOriginalName();
            if (strtolower($file->getClientOriginalExtension()) !== 'pdf' || !$this->isPdf($file)) {
                return $this->error('unsupported_type', "„{$name}” nije PDF. Skenirajte ponudu u PDF (u boji, 200–300 dpi).", 422);
            }
            if ($file->getSize() > self::MAX_FILE_BYTES) {
                return $this->error('file_too_large', "„{$name}” je veći od 100 MB. Skenirajte s manjom rezolucijom (200 dpi) ili podijelite u više PDF-ova.", 422);
            }
            $total += $file->getSize();
            $pageCounts[$index] = $this->countPages($file->getRealPath());
            $pages += $pageCounts[$index] ?? 0;
        }
        if ($total > self::MAX_TOTAL_BYTES) {
            return $this->error('total_too_large', 'Ukupna veličina skenova je veća od 200 MB.', 422);
        }
        if ($pages > self::MAX_PAGES) {
            return $this->error('too_many_pages', "Ponuda ima {$pages} stranica, a jedna provjera može najviše ".self::MAX_PAGES.'. Podijelite provjeru na dijelove.', 422);
        }

        $check = OfferCheck::create([
            'analysis_id' => $analysis->id,
            'user_id' => $this->user($request)->id,
            'status' => OfferCheck::STATUS_QUEUED,
            'note' => mb_substr(trim((string) $request->input('note', '')), 0, 255) ?: null,
        ]);

        $disk = Storage::disk('local');
        try {
            foreach ($files as $index => $file) {
                $stored = ($index + 1).'.pdf';
                $disk->putFileAs($check->storageDirectory(), $file, $stored);
                $check->files()->create([
                    'original_name' => mb_substr($file->getClientOriginalName(), 0, 255),
                    'path' => $check->storageDirectory().'/'.$stored,
                    'kind' => OfferCheckFile::KIND_PDF,
                    'mime_type' => 'application/pdf',
                    'size' => $file->getSize(),
                    'page_count' => $pageCounts[$index],
                ]);
            }
        } catch (\Throwable $e) {
            Log::error('Skenirana ponuda nije sačuvana', ['analysis' => $analysis->id, 'exception' => $e]);
            $disk->deleteDirectory($check->storageDirectory());
            $check->delete();

            return $this->error('storage_failed', 'Dokumenti nisu sačuvani na serveru. Pokušajte ponovo.', 500);
        }

        CheckOfferJob::dispatch($check->id);

        return response()->json(['check' => $check->fresh(['files', 'user'])->toSummary()], 201);
    }

    public function show(Request $request, int $id, int $checkId)
    {
        $check = $this->findCheck($request, $id, $checkId);

        return response()->json(['check' => $check->toSummary() + [
            'result' => $check->result,
            'model' => $check->model,
            'input_tokens' => $check->input_tokens,
            'output_tokens' => $check->output_tokens,
        ]]);
    }

    public function retry(Request $request, int $id, int $checkId)
    {
        $check = $this->findCheck($request, $id, $checkId);
        if ($check->status !== OfferCheck::STATUS_FAILED) {
            return $this->error('not_failed', 'Ponoviti se može samo provjera koja nije uspjela.', 409);
        }
        $check->forceFill(['status' => OfferCheck::STATUS_QUEUED, 'error_message' => null, 'result' => null])->save();
        CheckOfferJob::dispatch($check->id);

        return response()->json(['check' => $check->toSummary()]);
    }

    public function destroy(Request $request, int $id, int $checkId, TenderAiClient $ai)
    {
        $check = $this->findCheck($request, $id, $checkId);
        if ($check->status === OfferCheck::STATUS_PROCESSING) {
            return $this->error('check_busy', 'Provjera je u toku. Sačekajte da završi pa je obrišite.', 409);
        }
        self::purge($check);

        return response()->json(['ok' => true]);
    }

    public function file(Request $request, int $id, int $checkId, int $fileId)
    {
        $check = $this->findCheck($request, $id, $checkId);
        $file = $check->files->firstWhere('id', $fileId);
        abort_if(!$file || !Storage::disk('local')->exists($file->path), 404);

        return Storage::disk('local')->response($file->path, $file->original_name, ['Content-Type' => 'application/pdf']);
    }

    /** Briše provjeru, njene skenove na serveru i (ako postoje) kopije na Anthropic serveru. */
    public static function purge(OfferCheck $check): void
    {
        try {
            app(TenderAiClient::class)->forgetFiles($check->files()->whereNotNull('anthropic_file_id')->get()->all());
        } catch (\Throwable $e) {
            Log::info('Skenovi ponude nisu obrisani sa Anthropic servera', ['check' => $check->id, 'error' => $e->getMessage()]);
        }
        Storage::disk('local')->deleteDirectory($check->storageDirectory());
        $check->delete();
    }

    /**
     * Broj stranica PDF-a bez vanjskih biblioteka: najveći /Count u stablu stranica, inače broj /Type /Page objekata.
     * Kod PDF-ova s komprimovanim objektima broj nije vidljiv i vraća se null (provjera ide bez unaprijed poznatog broja).
     */
    public function countPages(string $path): ?int
    {
        $raw = @file_get_contents($path);
        if ($raw === false) {
            return null;
        }
        $max = 0;
        if (preg_match_all('/\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)|\/Count\s+(\d+)[^>]*?\/Type\s*\/Pages\b/s', $raw, $m)) {
            foreach (array_merge($m[1], $m[2]) as $value) {
                $max = max($max, (int) $value);
            }
        }
        if ($max === 0) {
            $max = preg_match_all('/\/Type\s*\/Page\b(?!s)/', $raw);
        }

        return $max > 0 ? $max : null;
    }

    private function isPdf(UploadedFile $file): bool
    {
        $handle = @fopen($file->getRealPath(), 'rb');
        if (!$handle) {
            return false;
        }
        $head = (string) fread($handle, 1024);
        fclose($handle);

        return str_contains($head, '%PDF-');
    }

    private function user(Request $request): User
    {
        return $request->attributes->get('user');
    }

    private function findAnalysis(Request $request, int $id): TenderAnalysis
    {
        $user = $this->user($request);
        $analysis = TenderAnalysis::find($id);
        abort_if(!$analysis || (!$user->is_admin && $analysis->user_id !== $user->id), 404);

        return $analysis;
    }

    private function findCheck(Request $request, int $id, int $checkId): OfferCheck
    {
        $analysis = $this->findAnalysis($request, $id);
        $check = OfferCheck::with(['files', 'user'])->where('analysis_id', $analysis->id)->find($checkId);
        abort_if(!$check, 404);

        return $check;
    }

    private function error(string $code, string $message, int $status)
    {
        return response()->json(['error' => $code, 'message' => $message], $status);
    }
}
