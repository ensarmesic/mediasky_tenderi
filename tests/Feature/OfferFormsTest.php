<?php

namespace Tests\Feature;

use App\Models\CompanyProfile;
use App\Models\TenderAnalysis;
use App\Models\User;
use App\Services\Offers\AmountInWords;
use App\Services\Offers\OfferPricing;
use App\Services\TenderAi\TenderAnalysisSchema;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;
use ZipArchive;

class OfferFormsTest extends TestCase
{
    use RefreshDatabase;

    private function user(bool $admin = false, string $name = 'tester'): User
    {
        return User::create(['name' => $name, 'username' => $name, 'email' => $name.'@test.local', 'password' => 'secret1', 'is_admin' => $admin, 'is_active' => true]);
    }

    private function analysis(User $user): TenderAnalysis
    {
        return TenderAnalysis::create([
            'user_id' => $user->id,
            'title' => 'Ucjevljenja kanala',
            'status' => 'completed',
            'result' => TenderAnalysisSchema::normalize([
                'overview' => [
                    'title' => 'Ucjevljenja kanala u MZ Bašigovci',
                    'procurement_number' => '01/2-04-89-2360/26',
                    'contracting_authority' => 'Grad Živinice',
                    'lots' => [['number' => '1', 'name' => 'Jelah', 'estimated_value' => '16.095,00'], ['number' => '2', 'name' => 'Lukavica', 'estimated_value' => '2.562,50']],
                ],
                'deadlines' => [['kind' => 'validity', 'label' => 'Važenje ponude', 'description' => '90 dana od isteka roka']],
                'required_documents' => [
                    ['name' => 'Obrazac za dostavljanje ponude', 'stage' => 'with_offer'],
                    ['name' => 'Uvjerenje o porezima', 'stage' => 'after_award'],
                ],
            ]),
        ]);
    }

    private function profile(): void
    {
        CompanyProfile::create(['data' => [
            'name' => 'Media Sky & Co d.o.o.', 'address' => 'Ulica 1', 'city' => 'Tuzla', 'postal_code' => '75000',
            'id_number' => '4200000000001', 'director_name' => 'Amir Amirović', 'director_title' => 'Direktor',
            'in_vat_system' => true, 'employees_count' => '25', 'default_payment_days' => '30',
        ]]);
    }

    private function calculatorState(User $user, int $analysisId): void
    {
        DB::table('app_state')->insert(['user_id' => $user->id, 'payload' => json_encode(['allTenders' => [[
            'id' => 't1', 'analysisId' => $analysisId, 'label' => 'Ucjevljenja',
            'state' => [
                'tenderName' => 'Ucjevljenja kanala', 'vatRate' => '17',
                'categories' => ['Lot 1 – Pripremni radovi', 'Lot 2 – Radovi'],
                'categoryDiscounts' => ['Lot 2 – Radovi' => '10'],
                'rows' => [
                    ['category' => 'Lot 1 – Pripremni radovi', 'itemCode' => '1', 'description' => 'Iskolčenje', 'unit' => 'paušal', 'qty' => '1', 'price' => '500'],
                    ['category' => 'Lot 1 – Pripremni radovi', 'itemCode' => '2', 'description' => 'Iskop', 'unit' => 'm3', 'qty' => '8.396,66', 'price' => '2,5'],
                    ['category' => 'Lot 2 – Radovi', 'itemCode' => '1', 'description' => 'Cijev fi400', 'unit' => "m'", 'qty' => '30', 'price' => '100'],
                ],
            ],
        ]]])]);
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
        $this->assertNotFalse($xml);
        $this->assertNotFalse(simplexml_load_string($xml), 'document.xml nije ispravan XML');

        return html_entity_decode(strip_tags(str_replace('</w:p>', "\n", $xml)), ENT_QUOTES | ENT_XML1, 'UTF-8');
    }

    public function test_amount_in_words(): void
    {
        $this->assertSame('pedesetdevethiljadašeststosedamdesetsedam KM i 50/100', AmountInWords::km(59677.50));
        $this->assertSame('hiljadu KM i 00/100', AmountInWords::km(1000));
        $this->assertSame('dvadesetjednahiljada KM i 00/100', AmountInWords::km(21000));
        $this->assertSame('dvijehiljadepetstošezdesetdva KM i 50/100', AmountInWords::km(2562.5));
        $this->assertSame('jedanaesthiljada KM i 00/100', AmountInWords::km(11000));
        $this->assertSame('jedanmiliondvjestopedesethiljada KM i 00/100', AmountInWords::km(1250000));
    }

    public function test_pricing_matches_calculator_rules(): void
    {
        $pricing = OfferPricing::fromTenderState([
            'vatRate' => '17',
            'categoryDiscounts' => ['Lot 2 – Radovi' => '10'],
            'rows' => [
                ['category' => 'Lot 1 – Pripremni', 'qty' => '8.396,66', 'price' => '2,5'],
                ['category' => 'Lot 1 – Pripremni', 'description' => 'Naslov', 'qty' => '', 'price' => ''],
                ['category' => 'Lot 2 – Radovi', 'qty' => '30', 'price' => '100'],
            ],
        ]);
        $this->assertSame(['1', '2'], array_column($pricing['lots'], 'lot'));
        $this->assertSame(20991.65, $pricing['lots'][0]['net']);
        $this->assertNull($pricing['lots'][0]['sections'][0]['rows'][1]['amount']);
        $this->assertSame(2700.0, $pricing['lots'][1]['net']);
        $totals = OfferPricing::totals(1000, 5, 17);
        $this->assertSame(['net' => 1000.0, 'discount_percent' => 5.0, 'discount' => 50.0, 'after_discount' => 950.0, 'vat_rate' => 17.0, 'vat' => 161.5, 'gross' => 1111.5], $totals);
    }

    public function test_offer_overview_shows_calculator_and_missing_profile(): void
    {
        $user = $this->user();
        $this->profile();
        $analysis = $this->analysis($user);
        $this->calculatorState($user, $analysis->id);
        $session = $this->withSession(['user_id' => $user->id]);

        $session->getJson("/api/analyses/{$analysis->id}/forms")->assertOk()
            ->assertJsonPath('missing_profile', [])
            ->assertJsonPath('calculator.lots.0.net', 21491.65)
            ->assertJsonMissingPath('forms');
        $values = $session->getJson("/api/analyses/{$analysis->id}/fill-values?discount=0&payment_days=45")->assertOk()->json();
        $this->assertSame('Media Sky & Co d.o.o.', $values['values']['firma.naziv']);
        $this->assertSame('45', $values['values']['ponuda.rok_placanja']);
        $this->assertSame('90', $values['values']['ponuda.rok_vazenja']);
        $this->assertSame('devedeset', $values['values']['ponuda.rok_vazenja_slovima']);
        $this->assertTrue($values['has_pricing']);
        // Word obrasci za ponudu više ne postoje.
        $session->get("/api/analyses/{$analysis->id}/forms/ponuda")->assertNotFound();
    }

    public function test_price_form_from_calculator_and_access_rules(): void
    {
        $user = $this->user();
        $other = $this->user(false, 'drugi');
        $this->profile();
        $analysis = $this->analysis($user);

        $this->withSession(['user_id' => $user->id])->getJson("/api/analyses/{$analysis->id}/forms")->assertOk()->assertJsonPath('calculator', null);
        $this->withSession(['user_id' => $other->id])->getJson("/api/analyses/{$analysis->id}/forms")->assertOk();
        $this->flushSession();
        $this->getJson("/api/analyses/{$analysis->id}/forms")->assertUnauthorized();

        $response = $this->withSession(['user_id' => $user->id])->post('/api/price-form', [
            'tender' => ['tenderName' => 'Kalkulacija', 'vatRate' => '17', 'rows' => [['category' => 'Radovi', 'itemCode' => '1', 'description' => 'Iskop', 'unit' => 'm3', 'qty' => '10', 'price' => '100']]],
            'discount_percent' => 10,
            'payment_days' => 30,
        ])->assertOk();
        $text = $this->docxText($response->baseResponse->getFile()->getContent());
        $this->assertStringContainsString('1.000,00', $text);
        $this->assertStringContainsString('1.053,00', $text);
        $this->assertStringContainsString('hiljadupedesettri + 00/100 KM', $text);

        $this->withSession(['user_id' => $user->id])->postJson('/api/price-form', ['tender' => ['rows' => []]])->assertStatus(422);
    }

    public function test_colleagues_see_calculations_and_forms_use_them_when_own_prices_are_missing(): void
    {
        $ana = $this->user(false, 'ana');
        $ivo = $this->user(false, 'ivo');
        $this->profile();
        $analysis = $this->analysis($ana);
        $tender = fn (string $id, string $price) => ['id' => $id, 'analysisId' => $analysis->id, 'updatedAt' => '2026-12-18T10:00:00Z', 'state' => [
            'tenderName' => 'Kanal', 'vatRate' => '17', 'categories' => ['Radovi'], 'categoryDiscounts' => ['Radovi' => '10'],
            'rows' => [['category' => 'Radovi', 'description' => 'Iskop', 'unit' => 'm3', 'qty' => '10', 'price' => $price]],
        ]];
        $save = fn (User $u, array $tenders) => $this->withSession(['user_id' => $u->id])->putJson('/api/state', ['allTenders' => $tenders, 'rows' => []])->assertOk();
        $save($ana, [$tender('t-1', '100')]);

        $this->withSession(['user_id' => $ivo->id])->getJson('/api/shared-tenders')->assertOk()->assertJsonCount(1, 'items')
            ->assertJsonPath('items.0.owner', 'ana')->assertJsonPath('items.0.net', 900);
        $this->getJson("/api/shared-tenders/{$ana->id}/t-1")->assertOk()->assertJsonPath('state.rows.0.price', '100')->assertJsonPath('lots.0.sections.0.net', 900);
        $this->getJson("/api/shared-tenders/{$ana->id}/nema")->assertNotFound();
        $this->getJson("/api/analyses/{$analysis->id}/forms")->assertJsonPath('calculator.owner', 'ana')->assertJsonPath('calculator.lots.0.net', 900);

        // Prazna vlastita kalkulacija ne sakriva koleginu, a vlastite cijene imaju prednost.
        $save($ivo, [$tender('t-2', '')]);
        $this->getJson("/api/analyses/{$analysis->id}/forms")->assertJsonPath('calculator.owner', 'ana');
        $save($ivo, [$tender('t-2', '50')]);
        $this->getJson("/api/analyses/{$analysis->id}/forms")->assertJsonPath('calculator.owner', null)->assertJsonPath('calculator.lots.0.net', 450);
        $this->withSession(['user_id' => $ana->id])->getJson('/api/shared-tenders')->assertJsonCount(1, 'items')->assertJsonPath('items.0.owner', 'ivo');

        $this->flushSession();
        $this->getJson('/api/shared-tenders')->assertUnauthorized();
    }

    public function test_price_history_suggests_similar_items(): void
    {
        $user = $this->user();
        $other = $this->user(false, 'kolega');
        DB::table('app_state')->insert(['user_id' => $other->id, 'payload' => json_encode(['allTenders' => [
            ['id' => 'old1', 'updatedAt' => '2026-10-01T10:00:00Z', 'state' => ['tenderName' => 'Kanal Jelah', 'rows' => [
                ['description' => 'Nabavka, transport i ugradnja korugovanih cijevi FI400 SN8', 'unit' => "m'", 'qty' => '20', 'price' => '62,50'],
                ['description' => 'Mašinski iskop rova u materijalu III kategorije', 'unit' => 'm3', 'qty' => '100', 'price' => '9'],
                ['description' => 'Asfaltiranje', 'unit' => 'm2', 'qty' => '10', 'price' => ''],
            ]]],
            ['id' => 'current', 'state' => ['tenderName' => 'Trenutni', 'rows' => [
                ['description' => 'Ugradnja korugovanih cijevi fi400 SN8', 'unit' => 'm1', 'qty' => '5', 'price' => '999'],
            ]]],
        ]])]);

        $response = $this->withSession(['user_id' => $user->id])->postJson('/api/price-history/suggest', [
            'tender_id' => 'current',
            'items' => [
                ['key' => '1', 'description' => 'Nabavka i ugradnja korugovane cijevi fi 400, SN8', 'unit' => 'm1'],
                ['key' => '2', 'description' => 'Iskop rova mašinski, III kategorija', 'unit' => 'm3'],
                ['key' => '3', 'description' => 'Postavljanje saobraćajnih znakova', 'unit' => 'kom'],
            ],
        ])->assertOk();

        $response->assertJsonPath('suggestions.1.price', 62.5)
            ->assertJsonPath('suggestions.1.tender', 'Kanal Jelah')
            ->assertJsonPath('suggestions.1.unit_match', true)
            ->assertJsonPath('suggestions.2.price', 9)
            ->assertJsonMissingPath('suggestions.3');
        $this->withSession(['user_id' => $user->id])->postJson('/api/price-history/suggest', ['items' => 'x'])->assertStatus(422);
    }

    public function test_company_data_is_shared_and_only_admin_changes_it(): void
    {
        $admin = $this->user(true, 'sef');
        $user = $this->user();
        $this->withSession(['user_id' => $admin->id]);
        $this->putJson('/api/company/profile', ['name' => 'Firma d.o.o.'])->assertOk();
        $doc = $this->postJson('/api/company/documents', ['title' => 'ISO 9001', 'type' => 'iso'])->assertCreated()->json('document.id');
        $reference = ['client' => 'Grad', 'subject' => 'Kanal', 'contract_type' => 'works', 'value' => 100];
        $ref = $this->postJson('/api/company/references', $reference)->assertCreated()->json('reference.id');

        // Običan korisnik vidi isto što je administrator unio.
        $this->withSession(['user_id' => $user->id]);
        $this->getJson('/api/company/profile')->assertOk()->assertJsonPath('profile.name', 'Firma d.o.o.');
        $this->getJson('/api/company/documents')->assertOk()->assertJsonPath('items.0.title', 'ISO 9001');
        $this->getJson('/api/company/references')->assertOk()->assertJsonPath('items.0.subject', 'Kanal');

        // Ali ništa ne može promijeniti.
        $this->putJson('/api/company/profile', ['name' => 'Druga'])->assertForbidden();
        $this->postJson('/api/company/documents', ['title' => 'X', 'type' => 'iso'])->assertForbidden();
        $this->postJson("/api/company/documents/$doc", ['title' => 'X', 'type' => 'iso'])->assertForbidden();
        $this->deleteJson("/api/company/documents/$doc")->assertForbidden();
        $this->postJson('/api/company/references', $reference)->assertForbidden();
        $this->putJson("/api/company/references/$ref", $reference)->assertForbidden();
        $this->deleteJson("/api/company/references/$ref")->assertForbidden();
        $this->getJson('/api/company/profile')->assertJsonPath('profile.name', 'Firma d.o.o.');
        $this->getJson('/api/company/documents')->assertJsonCount(1, 'items');
        $this->getJson('/api/company/references')->assertJsonCount(1, 'items');
    }

    public function test_company_profile_documents_and_references(): void
    {
        $user = $this->user(true);
        $session = $this->withSession(['user_id' => $user->id]);

        $session->putJson('/api/company/profile', ['name' => 'Firma d.o.o.', 'email' => 'ne-valja'])->assertStatus(422)->assertJsonPath('field', 'email');
        $session->putJson('/api/company/profile', ['name' => 'Firma d.o.o.', 'city' => 'Tuzla', 'in_vat_system' => false])
            ->assertOk()->assertJsonPath('profile.name', 'Firma d.o.o.')->assertJsonPath('profile.in_vat_system', false)
            ->assertJsonPath('missing', ['address', 'id_number', 'director_name']);

        $doc = $session->post('/api/company/documents', [
            'title' => 'Uvjerenje UIO', 'type' => 'taxes_indirect', 'issued_at' => now()->subMonths(2)->toDateString(),
        ], ['Accept' => 'application/json'])->assertCreated();
        $doc->assertJsonPath('document.three_month_rule', true)
            ->assertJsonPath('document.usable_until', now()->subMonths(2)->addMonthsNoOverflow(3)->toDateString())
            ->assertJsonPath('document.status', 'valid');
        $session->post('/api/company/documents', ['title' => 'Staro uvjerenje', 'type' => 'contributions', 'issued_at' => now()->subMonths(4)->toDateString()], ['Accept' => 'application/json'])
            ->assertJsonPath('document.status', 'expired');
        $session->post('/api/company/documents', ['title' => 'X', 'type' => 'nepostoji'], ['Accept' => 'application/json'])->assertStatus(422);

        $session->postJson('/api/company/references', [
            'client' => 'Grad Tuzla', 'subject' => 'Ucjevljenje kanala', 'contract_type' => 'works', 'value' => 75000, 'completed_at' => '2025-06-30',
        ])->assertCreated()->assertJsonPath('reference.contract_type_label', 'Radovi');
        $session->getJson('/api/company/references')->assertJsonCount(1, 'items');
    }
}
