<?php

namespace Tests\Feature;

use App\Http\Controllers\OfferController;
use App\Models\CompanyProfile;
use App\Models\TenderAnalysis;
use App\Models\TenderDocument;
use App\Models\User;
use App\Services\Offers\OfferValues;
use App\Services\Offers\TdAnnexes;
use App\Services\TenderAi\TenderAnalysisSchema;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class TdAnnexesTest extends TestCase
{
    use RefreshDatabase;

    public function test_annexes_and_fill_values_endpoints(): void
    {
        Storage::fake('local');
        CompanyProfile::create(['data' => ['name' => 'Media Sky d.o.o.', 'address' => 'II Ulica 59a', 'city' => 'Živinice', 'postal_code' => '75270', 'in_vat_system' => true]]);
        $user = User::create(['name' => 'T', 'username' => 'tester', 'email' => 't@test.local', 'password' => 'secret12', 'is_admin' => false, 'is_active' => true]);
        $other = User::create(['name' => 'O', 'username' => 'other', 'email' => 'o@test.local', 'password' => 'secret12', 'is_admin' => false, 'is_active' => true]);
        $analysis = TenderAnalysis::create(['user_id' => $user->id, 'title' => 'Vodovod', 'status' => 'completed', 'result' => [
            'overview' => ['title' => 'Vodovod', 'procurement_number' => '06-11-3420/26', 'contracting_authority' => 'Grad Lukavac', 'portal_notice_number' => '719-1-3-144/26'],
            'deadlines' => [['kind' => 'submission', 'date_iso' => '2026-12-08', 'label' => 'Rok', 'description' => '']],
        ]]);
        Storage::disk('local')->put('tenders/x/td.docx', 'nije pdf');
        TenderDocument::create(['analysis_id' => $analysis->id, 'original_name' => 'TD.docx', 'path' => 'tenders/x/td.docx', 'kind' => 'docx', 'mime_type' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'size' => 8, 'role' => 'td']);

        $session = $this->withSession(['user_id' => $user->id]);
        $docs = $session->getJson("/api/analyses/{$analysis->id}/annexes")->assertOk()->json('documents');
        $this->assertCount(1, $docs);
        $this->assertFalse($docs[0]['pdf']);
        $this->assertSame([], $docs[0]['annexes']);

        $fill = $session->getJson("/api/analyses/{$analysis->id}/fill-values")->assertOk()->json();
        $this->assertSame('Media Sky d.o.o.', $fill['values']['firma.naziv']);
        $this->assertSame('719-1-3-144/26', $fill['values']['tender.broj_obavjestenja']);
        $this->assertFalse($fill['has_pricing']);

        // Tuđa analiza nije dostupna.
        $this->withSession(['user_id' => $other->id])->getJson("/api/analyses/{$analysis->id}/fill-values")->assertNotFound();
    }

    public function test_annexes_are_found_by_page_heading_and_named_from_td_list(): void
    {
        $pages = [
            "Bosna i Hercegovina\nTENDERSKA DOKUMENTACIJA\nObrazac za cijenu ponude koji je dat kao Prilog 3. priprema se...",
            "Strana 2 od 9\nSastavni dio TD:\nPrilog 1 :  Obavještenje o nabavci;\nPrilog 2 :  Obrazac za ponudu;\nPrilog 3 :  Obrazac za cijenu ponude;\nPrilog 7:   Nacrt ugovora;\nPrilog 8: Garancija za ozbiljnost ponude;",
            "Strana 3 od 9\nPRILOG 2.\nOBRAZAC ZA  PONUDU\nstrana 1 od 2",
            "Strana 4 od 9\nIZJAVA PONUĐAČA\n1. U skladu sa ...",
            "Strana 5 od 9\nPRILOG 3.\nOBRAZAC ZA CIJENU PONUDE",
            "Strana 6 od 9\nPOZ OPIS RADOVA",
            "Strana 7 od 9\nPRILOG 7\nNACRT UGOVORA\nČlan 1.",
            "Strana 8 od 9\nPRILOG 8\nNAZIV I LOGO BANKE",
            "Strana 9 od 9\nPRILOG 11 - Izjava o roku isporuke",
        ];

        $result = (new TdAnnexes())->detect($pages);

        $this->assertSame(9, $result['pages']);
        $this->assertSame([
            ['number' => '2', 'title' => 'Obrazac za ponudu', 'kind' => 'form', 'from' => 3, 'to' => 4],
            ['number' => '3', 'title' => 'Obrazac za cijenu ponude', 'kind' => 'form', 'from' => 5, 'to' => 6],
            ['number' => '7', 'title' => 'Nacrt ugovora', 'kind' => 'contract', 'from' => 7, 'to' => 7],
            ['number' => '8', 'title' => 'Garancija za ozbiljnost ponude', 'kind' => 'bank', 'from' => 8, 'to' => 8],
            ['number' => '11', 'title' => 'Izjava o roku isporuke', 'kind' => 'form', 'from' => 9, 'to' => 9],
        ], $result['annexes']);
        // Prilog 1 je samo u spisku (obavještenje s Portala), nije u PDF-u.
        $this->assertSame([['number' => '1', 'title' => 'Obavještenje o nabavci', 'kind' => 'info']], $result['missing']);
    }

    public function test_repeated_heading_extends_the_same_annex(): void
    {
        $result = (new TdAnnexes())->detect(["Uvod", "PRILOG 4\nIZJAVA", "PRILOG 4\n(nastavak)", "PRILOG 5\nIZJAVA"]);

        $this->assertSame([[2, 3], [4, 4]], array_map(fn ($a) => [$a['from'], $a['to']], $result['annexes']));
        $this->assertSame('Izjava', $result['annexes'][0]['title']);
    }

    public function test_portal_notice_and_offer_values(): void
    {
        $result = TenderAnalysisSchema::normalize([
            'overview' => ['procurement_number' => '06-11-3420/26 (broj obavještenja na portalu: 719-1-3-144/26)'],
            'deadlines' => [['kind' => 'other', 'label' => 'Objava obavještenja o nabavci', 'date_iso' => '2026-11-16']],
        ]);
        $this->assertSame(['719-1-3-144/26', '2026-11-16'], OfferController::portalNotice($result));
        $explicit = TenderAnalysisSchema::normalize(['overview' => ['portal_notice_number' => '1170-1-1-55-3-12/26', 'notice_date_iso' => '2026-12-01']]);
        $this->assertSame(['1170-1-1-55-3-12/26', '2026-12-01'], OfferController::portalNotice($explicit));
        $this->assertSame('16.11.2026.', OfferValues::date('2026-11-16'));

        $values = OfferValues::values(['name' => 'Firma', 'city' => 'Živinice', 'in_vat_system' => true], ['validity_days' => 90, 'submission_date' => '2026-12-08', 'notice_date' => '2026-11-16'], null, ['payment_days' => 30]);
        $this->assertSame('90', $values['ponuda.rok_vazenja']);
        $this->assertSame('devedeset', $values['ponuda.rok_vazenja_slovima']);
        $this->assertSame('08.03.2027.', $values['ponuda.vazi_do']);
        $this->assertSame('trideset', $values['ponuda.rok_placanja_slovima']);
        $this->assertSame('16.11.2026.', $values['tender.datum_obavjestenja']);
    }
}
