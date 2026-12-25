<?php

namespace App\Http\Controllers;

use App\Models\TenderDocument;
use App\Services\Offers\PdfVersion;
use App\Services\TenderAi\DocumentTextExtractor;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Throwable;

/** PDF verzija tenderske dokumentacije koja je ubačena kao Word; original i analiza se ne mijenjaju. */
class PdfVersionController extends Controller
{
    private function document(int $id, int $documentId): TenderDocument
    {
        return TenderDocument::where('analysis_id', $id)->whereIn('role', [TenderDocument::ROLE_TD, TenderDocument::ROLE_AMENDMENT])->findOrFail($documentId);
    }

    public function show(int $id, int $documentId)
    {
        $document = $this->document($id, $documentId);
        abort_if(!$document->isWord() || $document->annexPath() === null, 404);

        return Storage::disk('local')->download($document->annexPath(), pathinfo($document->original_name, PATHINFO_FILENAME).'.pdf', ['Content-Type' => 'application/pdf']);
    }

    public function store(Request $request, int $id, int $documentId, PdfVersion $version, DocumentTextExtractor $extractor)
    {
        $document = $this->document($id, $documentId);
        $error = fn (string $code, string $message) => response()->json(['error' => $code, 'message' => $message], 422);
        if (!$document->isWord()) {
            return $error('not_word', 'PDF verzija se dodaje samo uz Word dokument (.docx).');
        }
        $file = $request->file('file');
        if (!$file || !$file->isValid() || $file->getSize() > TenderAnalysisController::MAX_FILE_BYTES || !str_starts_with((string) file_get_contents($file->getRealPath(), false, null, 0, 1024), '%PDF-')) {
            return $error('invalid_file', 'Izaberite PDF datoteku do 50 MB.');
        }
        $disk = Storage::disk('local');
        try {
            // Iz samog Worda, a ne iz teksta sačuvanog pri ubacivanju: raniji tekst može biti pročitan starijim pravilima.
            $word = $extractor->extract($disk->path($document->path), 'docx');
            $result = $version->compare($word, $file->getRealPath());
        } catch (Throwable) {
            return $error('unreadable', 'PDF se ne može pročitati. Sačuvajte ga ponovo iz Worda (Datoteka → Sačuvaj kao → PDF).');
        }
        $missing = count($result['missing']);
        $numbers = PdfVersion::changedNumbers($result);
        if ($numbers && $missing <= $result['checked'] * 0.05) {
            return $error('changed', 'PDF je iz druge verzije dokumenta: neki brojevi se ne slažu s Wordom (npr. "…'.implode('…", "…', array_slice($numbers, 0, 3)).'…"). Sačuvajte PDF iz istog Word dokumenta koji je ubačen u aplikaciju.');
        }
        if (!PdfVersion::matches($result)) {
            return $error('different', "Ovo nije PDF dokumenta \"{$document->original_name}\": tekst se ne slaže ({$missing} od {$result['checked']} dijelova nedostaje). PDF nije dodan.");
        }
        $disk->putFileAs(dirname($document->pdfVersionPath()), $file, basename($document->pdfVersionPath()));

        return response()->json(['ok' => true, 'pages' => $result['pages'], 'checked' => $result['checked'], 'missing' => $result['missing']]);
    }
}
