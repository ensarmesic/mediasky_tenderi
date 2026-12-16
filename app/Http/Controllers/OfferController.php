<?php

namespace App\Http\Controllers;

use App\Jobs\ExtractFormsJob;
use App\Models\CompanyProfile;
use App\Models\TenderAnalysis;
use App\Models\User;
use App\Services\Offers\FormTemplates;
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

        $templates = $this->templates($analysis);
        $byKey = [];
        foreach ($templates as $index => $template) {
            if ($template['key'] !== 'other') {
                $byKey[$template['key']] ??= $index;
            }
        }

        return response()->json([
            'forms' => collect(OfferDocuments::FORMS)->map(fn ($f, $key) => [
                'key' => $key,
                'label' => $f[0],
                'td' => isset($byKey[$key]) ? ['index' => $byKey[$key], 'name' => $templates[$byKey[$key]]['name'], 'source' => $templates[$byKey[$key]]['source']] : null,
            ])->values(),
            'td_forms' => collect($templates)->filter(fn ($t) => $t['key'] === 'other')->map(fn ($t, $index) => [
                'key' => 'td-'.$index,
                'label' => $t['name'],
                'source' => $t['source'],
                'needs_pricing' => in_array('price_table', array_column($t['blocks'], 'type'), true),
            ])->values(),
            'templates' => [
                'status' => $analysis->forms_status,
                'error' => $analysis->forms_error,
                'extracted_at' => $analysis->forms_extracted_at?->toIso8601String(),
                'count' => count($templates),
                'notes' => $analysis->form_templates['notes'] ?? '',
            ],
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
        $analysis = $this->findAnalysis($request, $id);
        $template = $this->templateFor($analysis, $form, $request->query('variant') === 'model');
        abort_unless($template !== null || isset(OfferDocuments::FORMS[$form]), 404);
        [$company, $tender, $pricing] = $this->context($request, $analysis);
        $needsPricing = $template ? in_array('price_table', array_column($template['blocks'], 'type'), true) : $form === 'cijena';
        if ($needsPricing && !$pricing) {
            return response()->json([
                'error' => 'no_calculation',
                'message' => 'Za obrazac za cijenu prvo prebacite stavke u kalkulator i unesite cijene.',
            ], 422);
        }

        $path = $template ? $this->renderTemplate($template, $company, $tender, $pricing) : $this->render($form, $company, $tender, $pricing);
        $slug = $template && !isset(OfferDocuments::FORMS[$form]) ? Str::slug(Str::limit($template['name'], 60, '')) : OfferDocuments::FORMS[$form][1];
        $filename = $slug.'-'.Str::slug(Str::limit($tender['title'] ?: 'tender', 50, '')).'.docx';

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
            $template = $this->templateFor($analysis, $form);
            $needsPricing = $template ? in_array('price_table', array_column($template['blocks'], 'type'), true) : $form === 'cijena';
            if ($needsPricing && !$pricing) {
                continue;
            }
            $path = $template ? $this->renderTemplate($template, $company, $tender, $pricing) : $this->render($form, $company, $tender, $pricing);
            $temp[] = $path;
            $zip->addFile($path, sprintf('%02d-%s.docx', ++$number, $slug));
        }
        // Dodatni obrasci koje traži ova TD (izjave, potvrde i slično).
        foreach ($this->templates($analysis) as $template) {
            if ($template['key'] !== 'other' || (in_array('price_table', array_column($template['blocks'], 'type'), true) && !$pricing)) {
                continue;
            }
            $path = $this->renderTemplate($template, $company, $tender, $pricing);
            $temp[] = $path;
            $zip->addFile($path, sprintf('%02d-%s.docx', ++$number, Str::slug(Str::limit($template['name'], 60, '')) ?: 'obrazac'));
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

    /** Claude izdvaja obrasce iz tenderske dokumentacije (jednom po tenderu). */
    public function extract(Request $request, int $id)
    {
        $analysis = $this->findAnalysis($request, $id);
        if (in_array($analysis->forms_status, ['queued', 'processing'], true)) {
            return response()->json(['error' => 'forms_busy', 'message' => 'Obrasci se već izdvajaju.'], 409);
        }
        $analysis->forceFill(['forms_status' => 'queued', 'forms_error' => null])->save();
        ExtractFormsJob::dispatch($analysis->id, $this->user($request)->id);

        return response()->json(['status' => $analysis->fresh()->forms_status]);
    }

    /** @return array<int, array> šabloni obrazaca iz TD (prazno ako nisu izdvojeni) */
    private function templates(TenderAnalysis $analysis): array
    {
        $forms = $analysis->form_templates['forms'] ?? [];

        return is_array($forms) ? $forms : [];
    }

    /** Šablon iz TD za standardni obrazac ili "td-N" za dodatni; null = koristi se model. */
    private function templateFor(TenderAnalysis $analysis, string $form, bool $preferModel = false): ?array
    {
        $templates = $this->templates($analysis);
        if (preg_match('/^td-(\d+)$/', $form, $m)) {
            return $templates[(int) $m[1]] ?? null;
        }
        if ($preferModel) {
            return null;
        }
        foreach ($templates as $template) {
            if ($template['key'] === $form) {
                return $template;
            }
        }

        return null;
    }

    private function renderTemplate(array $template, array $company, array $tender, ?array $pricing): string
    {
        $path = tempnam(sys_get_temp_dir(), 'tk_docx_');
        $this->documents->save($this->documents->buildFromTemplate($template, $company, $tender, $pricing), $path);

        return $path;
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
