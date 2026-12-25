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
        $this->withSession(['user_id' => $other->id])->getJson("/api/analyses/{$analysis->id}/fill-values")->assertOk();
    }

    public function test_manually_entered_portal_notice_goes_into_annexes(): void
    {
        $user = User::create(['name' => 'T', 'username' => 'tester', 'email' => 't@test.local', 'password' => 'secret12', 'is_admin' => false, 'is_active' => true]);
        // U TD je broj ostavljen prazan ("______/26 od 11.12.2026."), pa ga analiza nije našla.
        $analysis = TenderAnalysis::create(['user_id' => $user->id, 'title' => 'Kanali', 'status' => 'completed', 'result' => [
            'overview' => ['title' => 'Kanali', 'procurement_number' => '01/2-04-89-3001/26', 'portal_notice_number' => ''],
        ]]);
        $session = $this->withSession(['user_id' => $user->id]);

        $session->getJson("/api/analyses/{$analysis->id}/forms")->assertOk()
            ->assertJsonPath('notice.number', '')
            ->assertJsonPath('notice.found_number', '');

        $session->putJson("/api/analyses/{$analysis->id}/portal-notice", ['number' => ' 1170-1-3-77-3-12/26 ', 'date' => '2026-12-11'])->assertOk()
            ->assertJsonPath('notice.number', '1170-1-3-77-3-12/26')
            ->assertJsonPath('notice.date', '2026-12-11');
        $values = $session->getJson("/api/analyses/{$analysis->id}/fill-values")->assertOk()->json('values');
        $this->assertSame('1170-1-3-77-3-12/26', $values['tender.broj_obavjestenja']);
        $this->assertSame('11.12.2026.', $values['tender.datum_obavjestenja']);

        $session->putJson("/api/analyses/{$analysis->id}/portal-notice", ['number' => '', 'date' => '11.12.2026'])->assertStatus(422);

        // Prazno polje vraća ono što je našla analiza.
        $analysis->update(['result' => ['overview' => ['portal_notice_number' => '719-1-3-144/26', 'notice_date_iso' => '2026-12-10']]]);
        $session->putJson("/api/analyses/{$analysis->id}/portal-notice", ['number' => '', 'date' => ''])->assertOk()
            ->assertJsonPath('notice.number', '719-1-3-144/26')
            ->assertJsonPath('notice.date', '2026-12-10')
            ->assertJsonPath('notice.manual_number', '');
    }

    public function test_import_marks_each_row_with_its_lot_and_lists_lots(): void
    {
        $user = User::create(['name' => 'U', 'username' => 'uvoz', 'email' => 'u@test.local', 'password' => 'secret12', 'is_admin' => false, 'is_active' => true]);
        $item = fn (string $lot) => ['lot' => $lot, 'category' => 'Radovi', 'description' => "Stavka {$lot}", 'unit' => 'm', 'quantity' => '1'];
        $analysis = TenderAnalysis::create(['user_id' => $user->id, 'title' => 'Kanali', 'status' => 'completed', 'result' => [
            'overview' => ['lots' => [['number' => '1', 'name' => 'Jelah'], ['number' => 'Lot 2', 'name' => 'Lukavica']]],
            'items' => [$item('1'), $item('LOT 2'), $item('2')],
        ]]);
        $session = $this->withSession(['user_id' => $user->id]);

        $all = $session->getJson("/api/analyses/{$analysis->id}/calculator-import")->assertOk()->json();
        $this->assertSame([['lot' => '1', 'name' => 'Jelah'], ['lot' => '2', 'name' => 'Lukavica']], $all['lots']);
        $this->assertSame(['1', '2', '2'], array_column($all['rows'], 'lot'));
        $this->assertSame('Radovi', $all['rows'][0]['category']);

        $one = $session->getJson("/api/analyses/{$analysis->id}/calculator-import?lot=2")->assertOk()->json();
        $this->assertSame(['2'], array_column($one['lots'], 'lot'));
        $this->assertCount(2, $one['rows']);
    }

    public function test_lots_as_separate_calculator_tenders_are_never_summed(): void
    {
        $user = User::create(['name' => 'Z', 'username' => 'zaseban', 'email' => 'z@test.local', 'password' => 'secret12', 'is_admin' => false, 'is_active' => true]);
        $analysis = TenderAnalysis::create(['user_id' => $user->id, 'title' => 'Kanali', 'status' => 'completed', 'result' => ['overview' => ['title' => 'Kanali']]]);
        $tender = fn (string $lot, string $price) => ['analysisId' => $analysis->id, 'lot' => $lot, 'state' => [
            'tenderName' => "Lot {$lot}", 'vatRate' => 17, 'categories' => [],
            'rows' => [['category' => 'Radovi', 'unit' => 'm', 'qty' => '10', 'price' => $price]],
        ]];
        $fill = function (array $tenders, string $query = '') use ($user, $analysis) {
            \App\Models\CalculatorTender::query()->forceDelete();
            // Najnoviji je prvi u spisku, pa se upisuje zadnji.
            foreach (array_reverse($tenders) as $t) {
                $this->calculatorTender($user, $t);
            }

            return $this->withSession(['user_id' => $user->id])->getJson("/api/analyses/{$analysis->id}/fill-values{$query}")->assertOk()->json();
        };

        // Najnoviji tender istog lota je prvi u spisku; svaki lot ima svoj popust.
        $two = $fill([$tender('2', '50'), $tender('1', '100'), $tender('2', '999')], '?lot_discount[1]=10&lot_discount[2]=0');
        $this->assertSame(['1' => '1.053,00', '2' => '585,00'], array_map(fn ($v) => $v['ponuda.ukupno'], $two['lots']));
        $this->assertArrayNotHasKey('ponuda.ukupno', $two['values']);
        $this->assertSame([], $two['categories']);
        $this->assertSame([['title' => 'Radovi', 'net' => '500,00']], $two['lot_categories']['2']);

        // Nudi se samo jedan lot: njegov iznos je i iznos ponude.
        $this->assertSame('1.170,00', $fill([$tender('1', '100')])['values']['ponuda.ukupno']);
        $this->getJson("/api/analyses/{$analysis->id}/forms")->assertJsonPath('calculator.lots', [['lot' => '1', 'net' => 1000]]);
    }

    public function test_heading_repeated_on_every_page_is_still_an_annex(): void
    {
        $result = (new TdAnnexes())->detect(["Izmjena TD\nBroj 1", "PRILOG 3.\nOBRAZAC ZA CIJENU", "PRILOG 3.\nPOZ OPIS", "PRILOG 3.\nREKAPITULACIJA"]);

        $this->assertSame([['3', 2, 4]], array_map(fn ($a) => [$a['number'], $a['from'], $a['to']], $result['annexes']));
    }

    public function test_annex_published_again_in_amendment_replaces_the_old_one(): void
    {
        $documents = TdAnnexes::markReplaced([
            ['name' => 'TD.pdf', 'role' => 'td', 'annexes' => [['number' => '2'], ['number' => '3', 'lot' => '1'], ['number' => '3', 'lot' => '2']]],
            ['name' => 'Izmjena.pdf', 'role' => 'amendment', 'annexes' => [['number' => '3', 'lot' => '2']]],
        ]);

        $this->assertSame([null, null, 'Izmjena.pdf'], array_map(fn ($a) => $a['replaced_by'] ?? null, $documents[0]['annexes']));
        $this->assertArrayNotHasKey('replaced_by', $documents[1]['annexes'][0]);
    }

    public function test_fill_values_are_separate_for_each_lot_and_empty_without_prices(): void
    {
        $user = User::create(['name' => 'L', 'username' => 'lot', 'email' => 'l@test.local', 'password' => 'secret12', 'is_admin' => false, 'is_active' => true]);
        $analysis = TenderAnalysis::create(['user_id' => $user->id, 'title' => 'Kanali', 'status' => 'completed', 'result' => ['overview' => ['title' => 'Kanali']]]);
        $fill = function (string $price1, string $price2) use ($user, $analysis) {
            $row = fn ($lot, $price) => ['category' => "Lot {$lot} – Radovi", 'description' => 'x', 'unit' => 'm', 'qty' => '10', 'price' => $price];
            $state = ['tenderName' => 'Kanali', 'vatRate' => 17, 'categories' => [], 'rows' => [$row(1, $price1), $row(2, $price2)]];
            \App\Models\CalculatorTender::query()->forceDelete();
            $this->calculatorTender($user, ['analysisId' => $analysis->id, 'state' => $state]);

            return $this->withSession(['user_id' => $user->id])->getJson("/api/analyses/{$analysis->id}/fill-values")->assertOk()->json();
        };

        $priced = $fill('100', '');
        $this->assertSame('1.170,00', $priced['lots']['1']['ponuda.ukupno']);
        $this->assertArrayNotHasKey('2', $priced['lots']);
        $this->assertArrayNotHasKey('2', $priced['lot_items']);
        $this->assertSame('100,00', $priced['lot_items']['1'][0]['price']);

        $empty = $fill('', '');
        $this->assertFalse($empty['has_pricing']);
        $this->assertArrayNotHasKey('ponuda.ukupno', $empty['values']);
    }

    public function test_annexes_in_brackets_after_footer_without_spaces_and_split_by_lot(): void
    {
        $footer = "GradŽivinice–Ul.A.Izetbegovićabr.28\nE-mail:info@grad.ba\n";
        $result = (new TdAnnexes())->detect([
            "{$footer}1\nTENDERSKADOKUMENTACIJA",
            "{$footer}2\nPRILOZI:\nANEKS1.Obavještenjeonabavci–sažetak\nANEKS3.Obrazaczacijenuponude(zasvakiLotposebno)\nANEKS5.ObrazacIzjaveoispunjenostiuslovaizčlana45.ZJNBiH\nANEKS9.Nacrt/urnekugovora",
            "{$footer}3\n(Aneks3.)\nOBRAZACZACIJENUPONUDE\n“OdvodnjauMZBašigovci”-Lot1\nNazivponuđača:",
            "{$footer}4\nUKUPNOBEZPDV-a:",
            "{$footer}5\n(Aneks3.)\nOBRAZACZACIJENUPONUDE\n“Ucjevljenjekanala”-Lot2",
            "{$footer}6\n(Aneks5.)\nIzjava",
            "{$footer}7\n(ANEKS9)\n–NACRT(URNEK)UGOVORA–zasegment/Lot___",
        ]);

        $this->assertSame([
            ['Obrazac za cijenu ponude – Lot 1', 'form', 3, 4],
            ['Obrazac za cijenu ponude – Lot 2', 'form', 5, 5],
            ['Obrazac Izjave o ispunjenosti uslova iz člana 45. ZJN BiH', 'form', 6, 6],
            ['Nacrt/urnek ugovora', 'contract', 7, 7],
        ], array_map(fn ($a) => [$a['title'], $a['kind'], $a['from'], $a['to']], $result['annexes']));
        $this->assertSame(['Obavještenje o nabavci – sažetak'], array_column($result['missing'], 'title'));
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
