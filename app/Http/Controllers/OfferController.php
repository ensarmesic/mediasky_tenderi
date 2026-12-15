<?php

namespace App\Http\Controllers;

use App\Models\CompanyProfile;
use App\Models\TenderAnalysis;
use App\Models\User;
use App\Services\Offers\OfferDocuments;
use App\Services\Offers\OfferPricing;
use App\Services\TenderAi\TenderAnalysisSchema;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use ZipArchive;

/** Popunjeni Word obrasci za ponudu i obrazac za cijenu iz kalkulatora. */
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

    /** Pregled: koji obrasci postoje, da li je kalkulacija povezana i šta nedostaje u profilu firme. */
    public function index(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($request, $id);
        $profile = CompanyProfile::current();
        $state = $this->calculatorTender($request, $analysis);
        $pricing = $state ? OfferPricing::fromTenderState($state) : null;

        return response()->json([
            'forms' => collect(OfferDocuments::FORMS)->map(fn ($f, $key) => ['key' => $key, 'label' => $f[0]])->values(),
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

    public function download(Request $request, int $id, string $form)
    {
        abort_unless(isset(OfferDocuments::FORMS[$form]), 404);
        $analysis = $this->findAnalysis($request, $id);
        [$company, $tender, $pricing] = $this->context($request, $analysis);
        if ($form === 'cijena' && !$pricing) {
            return response()->json([
                'error' => 'no_calculation',
                'message' => 'Za obrazac za cijenu prvo prebacite stavke u kalkulator i unesite cijene.',
            ], 422);
        }

        $path = $this->render($form, $company, $tender, $pricing);
        $filename = OfferDocuments::FORMS[$form][1].'-'.Str::slug(Str::limit($tender['title'] ?: 'tender', 50, '')).'.docx';

        return response()->download($path, $filename, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ])->deleteFileAfterSend();
    }

    /** Svi obrasci u jednom ZIP-u. */
    public function downloadAll(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($request, $id);
        [$company, $tender, $pricing] = $this->context($request, $analysis);

        $zipPath = tempnam(sys_get_temp_dir(), 'tk_zip_');
        $zip = new ZipArchive();
        $zip->open($zipPath, ZipArchive::OVERWRITE);
        $temp = [];
        $number = 0;
        foreach (OfferDocuments::FORMS as $form => [$label, $slug]) {
            if ($form === 'cijena' && !$pricing) {
                continue;
            }
            $path = $this->render($form, $company, $tender, $pricing);
            $temp[] = $path;
            $zip->addFile($path, sprintf('%02d-%s.docx', ++$number, $slug));
        }
        $zip->close();
        foreach ($temp as $path) {
            @unlink($path);
        }

        $filename = 'obrasci-'.Str::slug(Str::limit($tender['title'] ?: 'tender', 50, '')).'.zip';

        return response()->download($zipPath, $filename, ['Content-Type' => 'application/zip'])->deleteFileAfterSend();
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

        $path = $this->render('cijena', $company, $tender, $pricing);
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

    private function render(string $form, array $company, array $tender, ?array $pricing): string
    {
        $path = tempnam(sys_get_temp_dir(), 'tk_docx_');
        $this->documents->save($this->documents->build($form, $company, $tender, $pricing), $path);

        return $path;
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

        return [
            'title' => $result['overview']['title'] ?: $analysis->title,
            'number' => $result['overview']['procurement_number'],
            'authority' => $result['overview']['contracting_authority'],
            'lots' => $result['overview']['lots'],
            'validity_days' => $validity,
            'documents' => $documents,
        ];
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
