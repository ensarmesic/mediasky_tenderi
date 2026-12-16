<?php

namespace Tests\Feature;

use App\Http\Controllers\OfferController;
use App\Models\CompanyProfile;
use App\Models\TenderAnalysis;
use App\Models\User;
use App\Services\Offers\FormTemplates;
use App\Services\Offers\OfferDocuments;
use App\Services\Offers\OfferPricing;
use App\Services\TenderAi\TenderAiClient;
use App\Services\TenderAi\TenderAnalysisSchema;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;
use ZipArchive;

require_once __DIR__.'/TenderAnalysisApiTest.php';

class FormTemplatesTest extends TestCase
{
    use RefreshDatabase;

    private FakeTenderAi $ai;

    protected function setUp(): void
    {
        parent::setUp();
        $this->ai = new FakeTenderAi();
        $this->app->instance(TenderAiClient::class, $this->ai);
        CompanyProfile::create(['data' => [
            'name' => 'Media Sky d.o.o.', 'address' => 'II Ulica 59a', 'city' => 'Živinice', 'postal_code' => '75270',
            'id_number' => '4218000000000', 'director_name' => 'Amir Amirović', 'director_title' => 'Direktor',
            'in_vat_system' => true, 'default_payment_days' => '30',
        ]]);
    }

    private function block(string $type, array $fields = []): array
    {
        return $fields + ['type' => $type, 'text' => '', 'rows' => [], 'columns' => [], 'cells' => [], 'items' => [], 'price_columns' => []];
    }

    private function formsResponse(): array
    {
        return ['notes' => '', 'forms' => [
            ['key' => 'ponuda', 'name' => 'Prilog 1 - Obrazac za dostavljanje ponude', 'source' => 'TD, str. 21', 'blocks' => [
                $this->block('heading', ['text' => 'PONUDA ZA GRAD LUKAVAC']),
                $this->block('paragraph', ['text' => 'Ponuđač {{firma.naziv}} dostavlja ponudu za "{{tender.naziv}}", obavještenje {{tender.broj_obavjestenja}} od {{tender.datum_obavjestenja}}. Tajno polje: {{firma.lozinka}}.']),
                $this->block('fields', ['rows' => [['label' => 'Cijena bez PDV-a:', 'value' => '{{ponuda.cijena_bez_pdv}}'], ['label' => 'Slovima:', 'value' => '{{ponuda.slovima}}']]]),
                $this->block('signature', ['text' => 'M.P.   Potpis ovlaštenog lica']),
            ]],
            ['key' => 'cijena', 'name' => 'Prilog 3 - Obrazac za cijenu', 'source' => 'TD, str. 25', 'blocks' => [
                $this->block('heading', ['text' => 'OBRAZAC ZA CIJENU – {{tender.lot}}']),
                $this->block('price_table', ['columns' => ['Rb.', 'Naziv stavke', 'J. mj.', 'Kol.', 'Cijena', 'Ukupno', 'Napomena'], 'price_columns' => ['code', 'description', 'unit', 'qty', 'unit_price', 'amount']]),
                $this->block('fields', ['rows' => [['label' => 'UKUPNO S PDV-om:', 'value' => '{{ponuda.ukupno}}']]]),
            ]],
            ['key' => 'ponuda', 'name' => 'Izjava o prihvatanju nacrta ugovora', 'source' => 'TD, str. 30', 'blocks' => [
                $this->block('paragraph', ['text' => 'Ovim izjavljujemo da {{firma.naziv}} prihvata nacrt ugovora u cijelosti.']),
                $this->block('signature'),
            ]],
            ['key' => 'izjava-52', 'name' => 'Prazan obrazac', 'source' => '', 'blocks' => [$this->block('paragraph')]],
        ]];
    }

    private function analysis(User $user): TenderAnalysis
    {
        $analysis = TenderAnalysis::create(['user_id' => $user->id, 'title' => 'Vodovod', 'status' => 'completed']);
        $analysis->forceFill(['result' => TenderAnalysisSchema::normalize([
            'overview' => ['title' => 'Izgradnja vodovoda MZ Babice', 'procurement_number' => '06-11-3420/26 (broj obavještenja na portalu: 719-1-3-144/26)', 'contracting_authority' => 'Grad Lukavac'],
            'deadlines' => [['kind' => 'other', 'label' => 'Objava obavještenja o nabavci', 'date_iso' => '2026-11-16', 'time' => '', 'description' => '', 'source' => '']],
        ])])->save();

        return $analysis;
    }

    private function docxText(string $content): string
    {
        $path = tempnam(sys_get_temp_dir(), 'docx_test');
        file_put_contents($path, $content);
        $zip = new ZipArchive();
        $this->assertTrue($zip->open($path) === true, 'Dokument nije ispravan .docx');
        $xml = $zip->getFromName('word/document.xml');
        $zip->close();
        @unlink($path);
        $this->assertNotFalse(simplexml_load_string($xml), 'document.xml nije ispravan XML');

        return html_entity_decode(strip_tags(str_replace('</w:p>', "\n", $xml)), ENT_QUOTES | ENT_XML1, 'UTF-8');
    }

    public function test_normalize_cleans_unknown_fields_duplicates_and_empty_forms(): void
    {
        $result = FormTemplates::normalize($this->formsResponse());

        $this->assertCount(3, $result['forms']);
        $this->assertStringContainsString('Tajno polje: ________', $result['forms'][0]['blocks'][1]['text']);
        $this->assertStringContainsString('{{firma.naziv}}', $result['forms'][0]['blocks'][1]['text']);
        // Drugi obrazac iste vrste postaje dodatni obrazac.
        $this->assertSame('other', $result['forms'][2]['key']);
        // Kolona bez mapiranja dobija "other".
        $this->assertSame('other', $result['forms'][1]['blocks'][1]['price_columns'][6]);
        $this->assertSame('Ponuđač Firma i ____________.', FormTemplates::fill('Ponuđač {{firma.naziv}} i {{firma.pdv_broj}}.', ['firma.naziv' => 'Firma']));

        // Obrazac koji ima samo napomenu (npr. bankovna garancija nakon izbora) nema šta popuniti i preskače se.
        $onlyNote = FormTemplates::normalize(['notes' => '', 'forms' => [['key' => 'other', 'name' => 'Garancija banke', 'source' => '', 'blocks' => [$this->block('note', ['text' => 'Dostavlja banka.'])]]]]);
        $this->assertSame([], $onlyNote['forms']);
    }

    public function test_portal_notice_from_older_analyses(): void
    {
        $result = TenderAnalysisSchema::normalize([
            'overview' => ['procurement_number' => '06-11-3420/26 (broj obavještenja na portalu: 719-1-3-144/26)'],
            'deadlines' => [['kind' => 'other', 'label' => 'Objava obavještenja o nabavci', 'date_iso' => '2026-11-16']],
        ]);
        $this->assertSame(['719-1-3-144/26', '2026-11-16'], OfferController::portalNotice($result));

        $explicit = TenderAnalysisSchema::normalize(['overview' => ['portal_notice_number' => '1170-1-1-55-3-12/26', 'notice_date_iso' => '2026-12-01']]);
        $this->assertSame(['1170-1-1-55-3-12/26', '2026-12-01'], OfferController::portalNotice($explicit));
        $this->assertSame('16.11.2026.', OfferDocuments::date('2026-11-16'));
    }

    public function test_extract_then_download_td_forms_and_model(): void
    {
        $user = User::create(['name' => 'T', 'username' => 'tester', 'email' => 't@test.local', 'password' => 'secret1', 'is_admin' => false, 'is_active' => true]);
        $analysis = $this->analysis($user);
        $this->ai->formsResponse = $this->formsResponse();
        $session = $this->withSession(['user_id' => $user->id]);

        $session->getJson("/api/analyses/{$analysis->id}/forms")->assertJsonPath('templates.status', null)->assertJsonPath('forms.0.td', null);
        $session->postJson("/api/analyses/{$analysis->id}/forms/extract")->assertOk();

        $this->assertSame('completed', $analysis->fresh()->forms_status);
        $this->assertDatabaseHas('ai_usage_logs', ['task' => 'forms', 'analysis_id' => $analysis->id]);
        $index = $session->getJson("/api/analyses/{$analysis->id}/forms")->assertOk()
            ->assertJsonPath('templates.count', 3)
            ->assertJsonPath('forms.0.td.name', 'Prilog 1 - Obrazac za dostavljanje ponude')
            ->assertJsonPath('td_forms.0.key', 'td-2')
            ->assertJsonPath('td_forms.0.label', 'Izjava o prihvatanju nacrta ugovora');

        // Obrazac za ponudu iz TD: tekst ugovornog organa + podaci firme i tendera.
        $td = $this->docxText($session->get("/api/analyses/{$analysis->id}/forms/ponuda")->assertOk()->baseResponse->getFile()->getContent());
        $this->assertStringContainsString('PONUDA ZA GRAD LUKAVAC', $td);
        $this->assertStringContainsString('Ponuđač Media Sky d.o.o. dostavlja ponudu za "Izgradnja vodovoda MZ Babice", obavještenje 719-1-3-144/26 od 16.11.2026.', $td);
        $this->assertStringContainsString('Amir Amirović, Direktor', $td);
        $this->assertStringNotContainsString('{{', $td);

        // Model Agencije je i dalje dostupan i sada ima broj obavještenja.
        $model = $this->docxText($session->get("/api/analyses/{$analysis->id}/forms/ponuda?variant=model")->assertOk()->baseResponse->getFile()->getContent());
        $this->assertStringContainsString('OBRAZAC ZA DOSTAVLJANJE PONUDE', $model);
        $this->assertStringContainsString('Broj obavještenja sa Portala JN: 719-1-3-144/26', $model);

        $extra = $this->docxText($session->get("/api/analyses/{$analysis->id}/forms/td-2")->assertOk()->baseResponse->getFile()->getContent());
        $this->assertStringContainsString('Media Sky d.o.o. prihvata nacrt ugovora', $extra);
        $session->get("/api/analyses/{$analysis->id}/forms/td-9")->assertNotFound();

        // Obrazac za cijenu iz TD traži kalkulaciju.
        $session->getJson("/api/analyses/{$analysis->id}/forms/cijena")->assertStatus(422)->assertJsonPath('error', 'no_calculation');
    }

    public function test_td_price_form_uses_tender_columns_and_calculator_items(): void
    {
        $template = FormTemplates::normalize($this->formsResponse())['forms'][1];
        $pricing = OfferPricing::fromTenderState([
            'tenderName' => 'Vodovod', 'vatRate' => '17', 'categories' => ['Pripremni radovi'],
            'rows' => [['category' => 'Pripremni radovi', 'itemCode' => '1.1', 'description' => 'Iskolčenje trase', 'unit' => 'paušal', 'qty' => '1', 'price' => '1950']],
        ]);
        $pricing['discount_percent'] = 0;
        $pricing['payment_days'] = 30;
        $company = CompanyProfile::current()->values();

        $docs = new OfferDocuments();
        $path = tempnam(sys_get_temp_dir(), 'tpl');
        $docs->save($docs->buildFromTemplate($template, $company, ['title' => 'Vodovod', 'number' => '', 'authority' => '', 'lots' => [], 'validity_days' => 90, 'documents' => []], $pricing), $path);
        $text = $this->docxText(file_get_contents($path));
        @unlink($path);

        foreach (['Naziv stavke', 'Napomena', 'Iskolčenje trase', '1.950,00', '2.281,50'] as $expected) {
            $this->assertStringContainsString($expected, $text);
        }
    }

    public function test_forms_are_extracted_automatically_right_after_analysis(): void
    {
        $user = User::create(['name' => 'T', 'username' => 'tester', 'email' => 't@test.local', 'password' => 'secret1', 'is_admin' => false, 'is_active' => true]);
        $analysis = TenderAnalysis::create(['user_id' => $user->id, 'title' => 'Novi tender', 'status' => 'queued']);
        $this->ai->formsResponse = $this->formsResponse();

        (new \App\Jobs\AnalyzeTenderJob($analysis->id))->handle($this->ai);

        $fresh = $analysis->fresh();
        $this->assertSame('completed', $fresh->status);
        $this->assertSame('completed', $fresh->forms_status);
        $this->assertCount(3, $fresh->form_templates['forms']);
        $this->assertSame(['analyze', 'extractForms'], array_column($this->ai->calls, 0));
        $this->assertDatabaseHas('ai_usage_logs', ['task' => 'forms', 'analysis_id' => $analysis->id]);

        // Kad je automatsko izdvajanje isključeno, ostaje samo analiza (obrasci na klik).
        config(['services.anthropic.auto_forms' => false]);
        $this->ai->calls = [];
        $second = TenderAnalysis::create(['user_id' => $user->id, 'title' => 'Drugi', 'status' => 'queued']);
        (new \App\Jobs\AnalyzeTenderJob($second->id))->handle($this->ai);
        $this->assertSame(['analyze'], array_column($this->ai->calls, 0));
        $this->assertNull($second->fresh()->forms_status);
    }

    public function test_failed_form_extraction_keeps_the_analysis(): void
    {
        $user = User::create(['name' => 'T', 'username' => 'tester', 'email' => 't@test.local', 'password' => 'secret1', 'is_admin' => false, 'is_active' => true]);
        $analysis = TenderAnalysis::create(['user_id' => $user->id, 'title' => 'Novi tender', 'status' => 'completed']);
        $this->ai->failWith = new \App\Services\TenderAi\TenderAiException('overloaded');

        \App\Jobs\ExtractFormsJob::run($analysis, $this->ai, $user->id);

        $this->assertSame('failed', $analysis->fresh()->forms_status);
        $this->assertSame('completed', $analysis->fresh()->status);
        $this->assertStringContainsString('preopterećen', $analysis->fresh()->forms_error);
    }
}
