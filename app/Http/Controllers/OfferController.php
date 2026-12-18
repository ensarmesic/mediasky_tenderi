<?php

namespace App\Http\Controllers;

use App\Models\CompanyProfile;
use App\Models\TenderAnalysis;
use App\Models\User;
use App\Services\Offers\OfferDocuments;
use App\Services\Offers\OfferPricing;
use App\Services\Offers\OfferValues;
use App\Services\TenderAi\TenderAnalysisSchema;
use App\Services\Offers\TdAnnexes;
use App\Models\TenderDocument;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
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

    private function findAnalysis(Request $request, int $id): TenderAnalysis
    {
        $user = $this->user($request);
        $analysis = TenderAnalysis::find($id);
        abort_if(!$analysis || (!$user->is_admin && $analysis->user_id !== $user->id), 404);
        abort_if($analysis->status !== TenderAnalysis::STATUS_COMPLETED, 409, 'Analiza još nije završena.');

        return $analysis;
    }

    /** Pregled za karticu Obrasci: povezana kalkulacija i šta nedostaje u profilu firme. */
    public function index(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($request, $id);
        $profile = CompanyProfile::current();
        $state = $this->calculatorTender($request, $analysis);
        $pricing = $state ? OfferPricing::fromTenderState($state) : null;

        return response()->json([
            'missing_profile' => $profile->missingForForms(),
            'profile_labels' => array_intersect_key(CompanyProfile::FIELDS, array_flip($profile->missingForForms())),
            'calculator' => $pricing ? [
                'tender_name' => $pricing['name'],
                'net' => $pricing['net'],
                'lots' => array_map(fn ($l) => ['lot' => $l['lot'], 'net' => $l['net']], $pricing['lots']),
                'vat_rate' => $pricing['vat_rate'],
            ] : null,
            'default_payment_days' => (int) ($profile->values()['default_payment_days'] ?: 0),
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
            $user = $this->user($request);
            if ($analysis && $analysis->status === TenderAnalysis::STATUS_COMPLETED && ($user->is_admin || $analysis->user_id === $user->id)) {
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
        $analysis = $this->findAnalysis($request, $id);
        $documents = TenderDocument::where('analysis_id', $analysis->id)
            ->whereIn('role', [TenderDocument::ROLE_TD, TenderDocument::ROLE_AMENDMENT])
            ->orderByRaw("case when role = 'td' then 0 else 1 end")->orderBy('id')->get();

        return response()->json(['documents' => TdAnnexes::markReplaced($documents->map(function (TenderDocument $document) use ($annexes, $analysis) {
            $found = $annexes->forDocument($document);

            return [
                'id' => $document->id,
                'name' => $document->original_name,
                'role' => $document->role,
                'url' => "/api/analyses/{$analysis->id}/documents/{$document->id}",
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
        $analysis = $this->findAnalysis($request, $id);
        [$company, $tender, $pricing] = $this->context($request, $analysis);
        $totals = null;
        $categories = [];
        $lots = [];
        // Dok cijene nisu unesene iznosi ostaju prazni: "0,00 KM" u obrascu bi bila neprihvatljiva ponuda.
        if ($pricing && array_sum(array_column($pricing['lots'], 'net')) > 0) {
            $total = fn (float $net) => OfferPricing::totals(
                $net,
                (float) ($pricing['discount_percent'] ?? 0),
                (float) ($pricing['vat_rate'] ?? 17),
                (bool) ($company['in_vat_system'] ?? true),
            );
            $totals = $total(array_sum(array_column($pricing['lots'], 'net')));
            // Obrazac za cijenu se daje za svaki lot posebno: u njega idu samo iznosi tog lota.
            foreach ($pricing['lots'] as $lot) {
                if ($lot['lot'] !== '' && $lot['net'] > 0) {
                    $values = OfferValues::values($company, $tender, $total($lot['net']), $pricing, $lot['label']);
                    $lots[$lot['lot']] = array_filter($values, fn ($key) => str_starts_with($key, 'ponuda.'), ARRAY_FILTER_USE_KEY);
                }
            }
            foreach ($pricing['lots'] as $lot) {
                foreach ($lot['sections'] as $section) {
                    $categories[] = ['title' => $section['title'], 'net' => OfferPricing::money($section['net'])];
                }
            }
        }

        return response()->json([
            'values' => OfferValues::values($company, $tender, $totals, $pricing),
            'categories' => $categories,
            'lots' => (object) $lots,
            'has_pricing' => $totals !== null,
            'vat_rate' => (float) ($pricing['vat_rate'] ?? 17),
        ]);
    }

    private function context(Request $request, TenderAnalysis $analysis): array
    {
        $company = CompanyProfile::current()->values();
        $tender = $this->tenderContext($analysis);
        $pricing = null;
        if ($request->boolean('calculator', true) && ($state = $this->calculatorTender($request, $analysis))) {
            $pricing = OfferPricing::fromTenderState($state);
            $pricing['discount_percent'] = max(0, min(100, (float) $request->query('discount', 0)));
            $pricing['payment_days'] = (int) $request->query('payment_days', $company['default_payment_days'] ?: 0);
            $pricing['in_vat_system'] = $company['in_vat_system'];
            if (!$pricing['lots']) {
                $pricing = null;
            }
        }

        return [$company, $tender, $pricing];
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

        [$noticeNumber, $noticeDate] = self::portalNotice($result);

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

    /** Tender iz kalkulatora korisnika koji je nastao uvozom iz ove analize (ili ima isti naziv). */
    private function calculatorTender(Request $request, TenderAnalysis $analysis): ?array
    {
        $payload = DB::table('app_state')->where('user_id', $this->user($request)->id)->value('payload');
        $bundle = $payload ? (json_decode($payload, true) ?: []) : [];
        $tenders = is_array($bundle['allTenders'] ?? null) ? $bundle['allTenders'] : [];
        $byName = null;
        foreach ($tenders as $tender) {
            if ((int) ($tender['analysisId'] ?? 0) === $analysis->id && is_array($tender['state'] ?? null)) {
                return $tender['state'];
            }
            if (!$byName && trim((string) ($tender['state']['tenderName'] ?? '')) === trim($analysis->title)) {
                $byName = $tender['state'];
            }
        }

        return $byName;
    }
}
