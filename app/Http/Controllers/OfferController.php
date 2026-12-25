<?php

namespace App\Http\Controllers;

use App\Models\CalculatorTender;
use App\Models\CompanyProfile;
use App\Models\TenderAnalysis;
use App\Services\Offers\OfferDocuments;
use App\Services\Offers\OfferPricing;
use App\Services\Offers\OfferValues;
use App\Services\TenderAi\TenderAnalysisSchema;
use App\Services\Offers\TdAnnexes;
use App\Models\TenderDocument;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/** Obrasci za ponudu: prilozi iz PDF-a TD, vrijednosti za upis u njih i obrazac za cijenu iz kalkulatora. */
class OfferController extends Controller
{
    public function __construct(private readonly OfferDocuments $documents)
    {
    }

    private function user(Request $request): User
    {
        return $request->attributes->get('user');
    }

    private function findAnalysis(int $id): TenderAnalysis
    {
        return TenderAnalysis::findOrFail($id);
    }

    /** Pregled za karticu Obrasci: povezana kalkulacija i šta nedostaje u profilu firme. */
    public function index(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($id);
        $profile = CompanyProfile::current();
        $pricing = $this->calculatorPricing($analysis);

        return response()->json([
            'missing_profile' => $profile->missingForForms(),
            'profile_labels' => array_intersect_key(CompanyProfile::FIELDS, array_flip($profile->missingForForms())),
            'calculator' => $pricing ? [
                'tender_name' => $pricing['name'],
                'lots' => array_map(fn ($l) => ['lot' => $l['lot'], 'net' => $l['net']], $pricing['lots']),
                'vat_rate' => $pricing['vat_rate'],
            ] : null,
            'default_payment_days' => (int) ($profile->values()['default_payment_days'] ?: 0),
            'notice' => $this->noticeState($analysis),
            'offer_number' => $pricing['offer_number'] ?? '',
            'settings' => (object) ($analysis->offer_settings ?? []),
            'recommended_profile' => $profile->missingRecommended(),
        ]);
    }

    /** Obrazac za cijenu direktno iz kalkulatora (stanje tendera šalje frontend). */
    public function priceForm(Request $request)
    {
        $state = $request->input('tender');
        if (!is_array($state) || !is_array($state['rows'] ?? null) || !$state['rows']) {
            return response()->json(['error' => 'no_rows', 'message' => 'Tender nema stavki.'], 422);
        }
        $pricing = OfferPricing::fromTenderState($state);
        $pricing['discount_percent'] = max(0, min(100, (float) $request->input('discount_percent', 0)));
        $pricing['payment_days'] = (int) $request->input('payment_days', 0);
        $company = CompanyProfile::current()->values();
        $pricing['in_vat_system'] = $company['in_vat_system'];

        $tender = ['title' => $pricing['name'], 'number' => '', 'authority' => '', 'lots' => [], 'validity_days' => 90, 'documents' => []];
        $analysisId = (int) ($state['analysisId'] ?? $request->input('analysis_id', 0));
        if ($analysisId) {
            $analysis = TenderAnalysis::find($analysisId);
            if ($analysis && $analysis->status === TenderAnalysis::STATUS_COMPLETED) {
                $tender = $this->tenderContext($analysis);
            }
        }

        $path = tempnam(sys_get_temp_dir(), 'tk_docx_');
        $this->documents->save($this->documents->priceDocument($company, $tender, $pricing), $path);
        $filename = 'obrazac-za-cijenu-'.Str::slug(Str::limit($tender['title'] ?: 'tender', 50, '')).'.docx';

        return response()->download($path, $filename, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ])->deleteFileAfterSend();
    }

    /** Prijedlog cijena iz ranijih kalkulacija za stavke bez cijene. */
    public function suggestPrices(Request $request)
    {
        $items = $request->input('items');
        if (!is_array($items) || count($items) > 2000) {
            return response()->json(['error' => 'invalid_items', 'message' => 'Neispravan spisak stavki.'], 422);
        }
        $history = \App\Services\Offers\PriceHistory::load();
        $exclude = (string) $request->input('tender_id', '');
        $suggestions = [];
        foreach ($items as $item) {
            if (!is_array($item) || !isset($item['key'])) {
                continue;
            }
            $match = $history->suggest((string) ($item['description'] ?? ''), (string) ($item['unit'] ?? ''), $exclude);
            if ($match) {
                $suggestions[(string) $item['key']] = $match;
            }
        }

        return response()->json(['suggestions' => (object) $suggestions]);
    }

    /**
     * Prilozi iz same TD (PDF), razvrstani po vrsti, sa stranicama koje preglednik izdvaja iz originala.
     * Bez AI-a i bez troška; izmjene TD dolaze poslije osnovne dokumentacije.
     */
    public function annexes(Request $request, int $id, TdAnnexes $annexes)
    {
        $analysis = $this->findAnalysis($id);
        $documents = TenderDocument::where('analysis_id', $analysis->id)
            ->whereIn('role', [TenderDocument::ROLE_TD, TenderDocument::ROLE_AMENDMENT])
            ->orderByRaw("case when role = 'td' then 0 else 1 end")->orderBy('id')->get();

        return response()->json(['documents' => TdAnnexes::markReplaced($documents->map(function (TenderDocument $document) use ($annexes, $analysis) {
            $found = $annexes->forDocument($document);

            return [
                'id' => $document->id,
                'name' => $document->original_name,
                'role' => $document->role,
                'url' => "/api/analyses/{$analysis->id}/documents/{$document->id}".($document->isWord() ? '/pdf' : ''),
                // Word dokument: prilozi postoje tek kad se doda njegova PDF verzija.
                'word' => $document->isWord(),
                'pdf' => $found !== null,
                'pages' => $found['pages'] ?? null,
                'annexes' => $found['annexes'] ?? [],
                'missing' => $found['missing'] ?? [],
            ];
        })->values()->all())]);
    }

    /**
     * Vrijednosti za upis u originalne PDF priloge: podaci firme, tendera i iznosi iz kalkulatora,
     * plus zbir svake kategorije za rekapitulaciju u obrascu za cijenu.
     */
    public function fillValues(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($id);
        [$company, $tender, $pricing] = $this->context($request, $analysis);
        $totals = null;
        $categories = $lots = $lotCategories = [];
        $sections = fn (array $lot) => array_map(fn ($s) => ['title' => $s['title'], 'net' => $s['net'] > 0 ? OfferPricing::money($s['net']) : ''], $lot['sections']);
        $items = [];
        $lotItems = [];
        // Dok cijene nisu unesene iznosi ostaju prazni: "0,00 KM" u obrascu bi bila neprihvatljiva ponuda.
        $priced = array_values(array_filter($pricing['lots'] ?? [], fn ($lot) => $lot['net'] > 0));
        foreach ($priced as $lot) {
            $lotTotals = OfferPricing::totals(
                $lot['net'],
                $this->lotDiscount($request, $lot['lot']),
                (float) ($lot['vat_rate'] ?? $pricing['vat_rate'] ?? 17),
                (bool) ($company['in_vat_system'] ?? true),
            );
            if ($lot['lot'] !== '') {
                // Lot koji u kalkulatoru ima svoj broj ponude koristi njega.
                $lotPricing = ($lot['offer_number'] ?? '') !== '' ? ['lot_offer_number' => $lot['offer_number']] + $pricing : $pricing;
                $values = OfferValues::values($company, $tender, $lotTotals, $lotPricing, $lot['label']);
                $lots[$lot['lot']] = array_filter($values, fn ($key) => str_starts_with($key, 'ponuda.'), ARRAY_FILTER_USE_KEY);
                $lotCategories[$lot['lot']] = $sections($lot);
                $lotItems[$lot['lot']] = OfferPricing::items($lot);
            }
            // Lotovi su zasebne ponude i ne sabiraju se: zajednički iznos postoji samo kad se nudi jedan.
            if (count($priced) === 1) {
                $totals = $lotTotals;
                $categories = $sections($lot);
                $items = OfferPricing::items($lot);
            }
        }

        $values = OfferValues::values($company, $tender, $totals, $pricing);
        // Ugovor se popunjava za lot samo kad se nudi jedan.
        if (count($priced) === 1 && $priced[0]['lot'] !== '') {
            $values['tender.lot_broj'] = $priced[0]['lot'];
            foreach ($tender['lots'] as $lot) {
                if (trim(preg_replace('/^lot[\s.\-]*/iu', '', (string) $lot['number'])) === $priced[0]['lot']) {
                    $values['tender.lot_naziv'] = $lot['name'];
                }
            }
        }

        return response()->json([
            'values' => $values,
            'categories' => $categories,
            'lots' => (object) $lots,
            'lot_categories' => (object) $lotCategories,
            // Stavke s cijenama, redom iz kalkulatora: preglednik ih povezuje s redovima tabele u PDF-u.
            'items' => $items,
            'lot_items' => (object) $lotItems,
            'documents' => self::offerDocumentNames($tender['documents']),
            'has_pricing' => $priced !== [],
            'vat_rate' => (float) ($pricing['vat_rate'] ?? 17),
        ]);
    }

    /** Popust za lot: svaki lot može imati svoj ("lot_discount[2]=5"), inače važi zajednički "discount". */
    private function lotDiscount(Request $request, string $lot): float
    {
        $perLot = $request->query('lot_discount');
        $value = is_array($perLot) && $lot !== '' && is_scalar($perLot[$lot] ?? null) ? $perLot[$lot] : $request->query('discount', 0);

        return max(0, min(100, (float) $value));
    }

    private function context(Request $request, TenderAnalysis $analysis): array
    {
        $company = CompanyProfile::current()->values();
        $tender = $this->tenderContext($analysis);
        $pricing = null;
        if ($request->boolean('calculator', true) && ($pricing = $this->calculatorPricing($analysis))) {
            $pricing['payment_days'] = (int) $request->query('payment_days', $company['default_payment_days'] ?: 0);
            $pricing['in_vat_system'] = $company['in_vat_system'];
            if (!$pricing['lots']) {
                $pricing = null;
            }
        }
        // Broj i datum ponude s kartice; bez upisa broj dolazi iz kalkulatora.
        $number = mb_substr(trim((string) $request->query('offer_number', '')), 0, 60);
        $tender['offer_number'] = $number !== '' ? $number : ($pricing['offer_number'] ?? '');
        $date = (string) $request->query('offer_date', '');
        $tender['offer_date'] = TenderAnalysisSchema::isIsoDate($date) ? $date : '';

        return [$company, $tender, $pricing];
    }

    /** Dokumenti za "Sadržaj ponude": bez onih koji važe samo za grupu ponuđača ili podugovarače. */
    private static function offerDocumentNames(array $names): array
    {
        return array_values(array_filter($names, fn ($name) => !preg_match('/zajedni[čc]k|grup[aeiu]\s+ponu[đd]a[čc]|konzorcij|podugovar/iu', $name)));
    }

    private function tenderContext(TenderAnalysis $analysis): array
    {
        $result = TenderAnalysisSchema::normalize($analysis->result ?? []);
        $validity = 0;
        foreach ($result['deadlines'] as $deadline) {
            if ($deadline['kind'] === 'validity' && preg_match('/(\d{2,3})\s*(?:\(|dana)/u', $deadline['label'].' '.$deadline['description'], $m)) {
                $validity = (int) $m[1];
                break;
            }
        }
        $documents = [];
        foreach ($result['required_documents'] as $document) {
            if ($document['stage'] !== 'after_award' && $document['name'] !== '') {
                $documents[] = $document['name'];
            }
        }

        [$noticeNumber, $noticeDate] = self::noticeFor($analysis, $result);

        // Broj postupka bez dodatka "(broj obavještenja na portalu: ...)": broj obavještenja ima svoje polje.
        $number = trim(preg_replace('/\s*[(,;]?\s*broj obavje[sš]tenja[^)]*\)?\s*$/iu', '', $result['overview']['procurement_number']) ?? '');

        return [
            'title' => $result['overview']['title'] ?: $analysis->title,
            'number' => $number !== '' ? $number : $result['overview']['procurement_number'],
            'authority' => $result['overview']['contracting_authority'],
            'notice_number' => $noticeNumber,
            'notice_date' => $noticeDate,
            'lots' => $result['overview']['lots'],
            'validity_days' => $validity,
            'submission_date' => TenderAnalysisSchema::submissionDeadline($result) ?? '',
            'documents' => $documents,
        ];
    }

    /**
     * Broj i datum obavještenja za obrasce: ono što je korisnik upisao ima prednost, a prazno polje
     * popunjava se iz analize.
     *
     * @return array{0: string, 1: string} broj i datum (YYYY-MM-DD)
     */
    public static function noticeFor(TenderAnalysis $analysis, array $result): array
    {
        [$number, $date] = self::portalNotice($result);
        $manualNumber = trim((string) $analysis->portal_notice_number);
        $manualDate = $analysis->portal_notice_date?->format('Y-m-d') ?? '';

        return [$manualNumber !== '' ? $manualNumber : $number, $manualDate !== '' ? $manualDate : $date];
    }

    /** Korisnik upisuje broj i datum obavještenja s portala (prazno polje vraća vrijednost iz analize). */
    public function saveNotice(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($id);
        $number = trim((string) $request->input('number', ''));
        $date = trim((string) $request->input('date', ''));
        if (mb_strlen($number) > 100) {
            return response()->json(['error' => 'invalid_number', 'message' => 'Broj obavještenja je predug.'], 422);
        }
        if ($date !== '' && !TenderAnalysisSchema::isIsoDate($date)) {
            return response()->json(['error' => 'invalid_date', 'message' => 'Datum objave nije ispravan.'], 422);
        }
        $analysis->forceFill([
            'portal_notice_number' => $number !== '' ? $number : null,
            'portal_notice_date' => $date !== '' ? $date : null,
        ])->save();

        return response()->json(['notice' => $this->noticeState($analysis->fresh())]);
    }

    /** Stanje za karticu: važeći broj i datum, šta je našla analiza i šta je upisano ručno. */
    private function noticeState(TenderAnalysis $analysis): array
    {
        $result = TenderAnalysisSchema::normalize($analysis->result ?? []);
        [$foundNumber, $foundDate] = self::portalNotice($result);
        [$number, $date] = self::noticeFor($analysis, $result);

        return [
            'number' => $number,
            'date' => $date,
            'found_number' => $foundNumber,
            'found_date' => $foundDate,
            'manual_number' => (string) ($analysis->portal_notice_number ?? ''),
            'manual_date' => $analysis->portal_notice_date?->format('Y-m-d') ?? '',
        ];
    }

    /**
     * Broj i datum obavještenja s Portala JN: iz posebnih polja analize, a za starije analize iz teksta
     * broja postupka (npr. "... broj obavještenja na portalu: 719-1-3-144/26") i roka "Objava obavještenja".
     *
     * @return array{0: string, 1: string} broj i datum (YYYY-MM-DD)
     */
    public static function portalNotice(array $result): array
    {
        $overview = $result['overview'] ?? [];
        $number = trim((string) ($overview['portal_notice_number'] ?? ''));
        if ($number === '') {
            $haystack = ($overview['procurement_number'] ?? '').' '.($overview['title'] ?? '');
            if (preg_match('~\b\d{2,5}-\d-\d-\d{1,5}(?:-\d{1,4}){0,3}/\d{2}\b~u', $haystack, $m)) {
                $number = $m[0];
            }
        }
        $date = trim((string) ($overview['notice_date_iso'] ?? ''));
        if (!TenderAnalysisSchema::isIsoDate($date)) {
            $date = '';
            foreach ($result['deadlines'] ?? [] as $deadline) {
                if (preg_match('/objav/iu', ($deadline['label'] ?? '').' '.($deadline['description'] ?? ''))
                    && TenderAnalysisSchema::isIsoDate((string) ($deadline['date_iso'] ?? ''))) {
                    $date = $deadline['date_iso'];
                    break;
                }
            }
        }

        return [$number, $date];
    }

    /**
     * Cijene iz kalkulatora za ovu analizu. Svaki lot je zaseban tender u kalkulatoru; ovdje se slažu u spisak
     * lotova, ali se ne sabiraju. Ako je isti lot prebačen više puta, važi najnoviji tender.
     */
    private function calculatorPricing(TenderAnalysis $analysis): ?array
    {
        $linked = CalculatorTender::where('analysis_id', $analysis->id)->orderByDesc('id')->get();
        // Stariji tenderi nemaju vezu s analizom, pa se prepoznaju po nazivu.
        if ($linked->isEmpty()) {
            $linked = CalculatorTender::whereNull('analysis_id')->where('name', trim($analysis->title))->orderByDesc('id')->limit(1)->get();
        }
        if ($linked->isEmpty()) {
            return null;
        }

        $byLot = [];
        foreach ($linked as $tender) {
            $lot = $tender->lot;
            if ($lot === '' || isset($byLot[$lot])) {
                continue;
            }
            $pricing = OfferPricing::fromTenderState($tender->state());
            $byLot[$lot] = [
                'lot' => $lot,
                'label' => 'Lot '.$lot,
                'offer_number' => trim((string) $tender->offer_number),
                'sections' => array_merge([], ...array_column($pricing['lots'], 'sections')),
                'net' => $pricing['net'],
                'vat_rate' => $pricing['vat_rate'],
            ];
        }
        // Najnoviji tender bez lota znači da je predmjer prebačen kao cjelina.
        if (!$byLot) {
            return ['offer_number' => trim((string) $linked[0]->offer_number)] + OfferPricing::fromTenderState($linked[0]->state());
        }
        ksort($byLot, SORT_NATURAL);

        // Zajednički broj ponude samo kad svi lotovi imaju isti (ili se nudi jedan).
        $numbers = array_values(array_unique(array_filter(array_column($byLot, 'offer_number'))));

        return [
            'name' => $analysis->title,
            'vat_rate' => reset($byLot)['vat_rate'],
            'offer_number' => count($numbers) === 1 ? $numbers[0] : '',
            'lots' => array_values($byLot),
        ];
    }
}
