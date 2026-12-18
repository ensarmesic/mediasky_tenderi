<?php

namespace Tests\Feature;

use App\Models\OfferCheck;
use App\Models\TenderAnalysis;
use App\Models\User;
use App\Services\TenderAi\OfferCheckSchema;
use App\Services\TenderAi\TenderAiClient;
use App\Services\TenderAi\TenderAiException;
use App\Services\TenderAi\TenderAnalysisSchema;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

require_once __DIR__.'/TenderAnalysisApiTest.php';

class OfferCheckTest extends TestCase
{
    use RefreshDatabase;

    private FakeTenderAi $ai;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        $this->ai = new FakeTenderAi();
        $this->app->instance(TenderAiClient::class, $this->ai);
    }

    private function page(int $page, string $number, string $paraf = 'yes', int $file = 1): array
    {
        return ['file' => $file, 'page' => $page, 'number' => $number, 'paraf' => $paraf, 'signature' => 'no', 'stamp' => 'no', 'document' => 'Dokument', 'blank' => false, 'note' => ''];
    }

    private function response(array $pages, bool $paraf = true, string $declared = '', array $issues = []): array
    {
        return [
            'summary' => 'Pregledano.',
            'rules' => ['numbering_required' => true, 'paraf_required' => $paraf, 'binding' => 'jamstvenik', 'copies' => '1', 'source' => 'TD, str. 4'],
            'declared_total_pages' => $declared,
            'pages' => $pages,
            'documents' => [
                ['name' => 'Obrazac za ponudu', 'status' => 'ok', 'pages' => 'PDF 1–2', 'signed' => 'yes', 'stamped' => 'yes', 'certified' => 'not_required', 'issue_date' => '', 'note' => ''],
                ['name' => 'Uvjerenje o porezima', 'status' => 'missing', 'pages' => '', 'signed' => 'not_required', 'stamped' => 'not_required', 'certified' => 'not_required', 'issue_date' => '', 'note' => ''],
            ],
            'issues' => $issues,
            'consistency' => [['check' => 'Cijena', 'status' => 'ok', 'detail' => '']],
        ];
    }

    private function user(bool $admin = false, string $name = 'tester'): User
    {
        return User::create(['name' => $name, 'username' => $name, 'email' => $name.'@test.local', 'password' => 'secret1', 'is_admin' => $admin, 'is_active' => true]);
    }

    private function completedAnalysis(User $user): TenderAnalysis
    {
        $analysis = TenderAnalysis::create(['user_id' => $user->id, 'title' => 'Vodovod', 'status' => 'completed']);
        $analysis->forceFill(['result' => TenderAnalysisSchema::normalize([
            'overview' => ['title' => 'Vodovod MZ Babice', 'procurement_number' => '06-11-3420/26'],
            'deadlines' => [['kind' => 'submission', 'label' => 'Rok', 'date_iso' => '2026-12-28', 'time' => '10:00', 'description' => '', 'source' => '']],
            'requirements' => [
                ['category' => 'formal', 'title' => 'Ponuda mora biti numerisana i parafirana', 'description' => 'Sve stranice', 'mandatory' => true, 'evidence' => '', 'evidence_stage' => 'with_offer', 'source' => 'TD, str. 4'],
                ['category' => 'exclusion', 'title' => 'Izjava čl. 45', 'description' => '', 'mandatory' => true, 'evidence' => 'Ovjerena izjava', 'evidence_stage' => 'with_offer', 'source' => ''],
                ['category' => 'exclusion', 'title' => 'Uvjerenje o nekažnjavanju', 'description' => '', 'mandatory' => true, 'evidence' => 'Original', 'evidence_stage' => 'after_award', 'source' => ''],
            ],
            'required_documents' => [
                ['name' => 'Obrazac za ponudu', 'description' => '', 'form' => 'Prilog 1', 'issued_by' => '', 'max_age' => '', 'stage' => 'with_offer', 'source' => ''],
                ['name' => 'Garancija za izvršenje', 'description' => '', 'form' => '', 'issued_by' => 'Banka', 'max_age' => '', 'stage' => 'after_award', 'source' => ''],
            ],
        ])])->save();

        return $analysis;
    }

    private function pdf(string $name = 'ponuda.pdf', int $pages = 3): UploadedFile
    {
        $kids = implode(' ', array_map(fn ($i) => ($i + 3).' 0 R', range(1, $pages)));
        $body = "%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [{$kids}] /Count {$pages} >> endobj\n";
        for ($i = 1; $i <= $pages; $i++) {
            $body .= ($i + 3)." 0 obj << /Type /Page /Parent 2 0 R >> endobj\n";
        }

        return UploadedFile::fake()->createWithContent($name, $body."%%EOF\n");
    }

    /* ---------------------------------------------------------------- numeracija i parafi */

    public function test_numbering_detects_missing_numbers_gaps_duplicates_and_order(): void
    {
        $pages = [
            $this->page(1, '1'), $this->page(2, '2'), $this->page(3, ''),
            $this->page(4, '5'), $this->page(5, '5'), $this->page(6, '4'), $this->page(7, '7/7'),
        ];
        $n = OfferCheckSchema::numbering($pages, '');

        $this->assertSame([3], array_column($n['unnumbered'], 'page'));
        // Broj 4 postoji (samo na pogrešnom mjestu), pa nedostaju samo 3 i 6.
        $this->assertSame(['3', '6'], array_column($n['gaps'], 'missing'));
        $this->assertSame('5', $n['duplicates'][0]['number']);
        $this->assertCount(1, $n['out_of_order']);
        $this->assertStringContainsString('PDF str. 6', $n['out_of_order'][0]);
        // "7/7" znači da ponuda navodi 7 stranica, a skenirano je 7: nema neslaganja.
        $this->assertNull($n['declared_mismatch']);
        $this->assertSame([7, null], OfferCheckSchema::parseNumber('str. 7'));
        $this->assertSame([12, 124], OfferCheckSchema::parseNumber('12 od 124'));
        $this->assertNull(OfferCheckSchema::parseNumber(''));
    }

    public function test_declared_total_mismatch_and_unnumbered_offer(): void
    {
        $n = OfferCheckSchema::numbering([$this->page(1, '1'), $this->page(2, '2')], '5');
        $this->assertSame('Ponuda navodi 5 stranica, a skenirano je 2.', $n['declared_mismatch']);

        $none = OfferCheckSchema::numbering([$this->page(1, ''), $this->page(2, '')], '');
        $this->assertCount(2, $none['unnumbered']);
        $this->assertSame([], $none['gaps']);
    }

    public function test_page_list_groups_ranges_per_file(): void
    {
        $pages = [$this->page(3, ''), $this->page(4, ''), $this->page(5, ''), $this->page(9, ''), $this->page(1, '', 'yes', 2)];
        $this->assertSame('dok. 1, PDF str. 3–5, 9; dok. 2, PDF str. 1', OfferCheckSchema::pageList($pages, true));
        $this->assertSame('PDF str. 3–5, 9', OfferCheckSchema::pageList(array_slice($pages, 0, 4)));
    }

    public function test_finalize_adds_paraf_and_numbering_issues_and_verdict(): void
    {
        $result = OfferCheckSchema::finalize($this->response([
            $this->page(1, '1'), $this->page(2, '2', 'no'), $this->page(3, '4', 'unclear'),
        ], true, '', [
            ['severity' => 'major', 'category' => 'form', 'pages' => 'PDF str. 1', 'title' => 'Prazno polje', 'detail' => '', 'fix' => 'Popuniti', 'legal_basis' => ''],
        ]));

        $this->assertSame('critical', $result['verdict']);
        $this->assertSame(3, $result['pages_total']);
        $this->assertSame(1, $result['counts']['pages_without_paraf']);
        $this->assertSame(1, $result['counts']['documents_missing']);
        $titles = array_column($result['issues'], 'title');
        $this->assertContains('Stranice bez parafa (1)', $titles);
        $this->assertContains('Paraf nije jasno vidljiv (1)', $titles);
        $this->assertContains('Preskočeni brojevi stranica: 3', $titles);
        // Kritični problemi su prvi.
        $this->assertSame('critical', $result['issues'][0]['severity']);
        $this->assertSame('minor', end($result['issues'])['severity']);
    }

    public function test_paraf_is_not_reported_when_tender_does_not_require_it(): void
    {
        $response = $this->response([$this->page(1, '1', 'no'), $this->page(2, '2', 'no')], false);
        $response['documents'][1]['status'] = 'ok';
        $result = OfferCheckSchema::finalize($response);
        $this->assertNotContains('paraf', array_column($result['issues'], 'category'));
        $this->assertSame('ready', $result['verdict']);
    }

    public function test_context_contains_offer_requirements_but_not_after_award_items(): void
    {
        $user = $this->user();
        $context = OfferCheckSchema::context($this->completedAnalysis($user), ['profile' => ['name' => 'Media Sky d.o.o.', 'director_id_card' => 'TAJNO']], 'Lot 1');

        $this->assertSame('2026-12-28', $context['tender']['rok_za_ponude']);
        $this->assertSame('Lot 1', $context['tender']['napomena_ponudjaca']);
        $this->assertSame(['Ponuda mora biti numerisana i parafirana'], array_column($context['formalni_zahtjevi'], 'naziv'));
        $this->assertSame(['Izjava čl. 45'], array_column($context['uslovi_i_dokazi'], 'naziv'));
        $this->assertSame(['Obrazac za ponudu'], array_column($context['dokumenti_ponude'], 'naziv'));
        $this->assertSame(['name' => 'Media Sky d.o.o.'], $context['firma']);
    }

    /* ---------------------------------------------------------------- API */

    public function test_upload_runs_check_and_returns_report(): void
    {
        $user = $this->user();
        $analysis = $this->completedAnalysis($user);
        $this->ai->offerResponse = $this->response([$this->page(1, '1'), $this->page(2, '2'), $this->page(3, '3')]);
        $session = $this->withSession(['user_id' => $user->id]);

        $created = $session->post("/api/analyses/{$analysis->id}/offer-checks", ['files' => [$this->pdf()], 'note' => 'Lot 1'], ['Accept' => 'application/json'])
            ->assertCreated()->json('check');
        $this->assertSame(3, $created['files'][0]['page_count']);

        // Red poslova je u testovima sinhron: provjera je već završena.
        $check = OfferCheck::find($created['id']);
        $this->assertSame('completed', $check->status);
        $this->assertSame('Lot 1', $this->ai->calls[0][2]['tender']['napomena_ponudjaca']);
        Storage::disk('local')->assertExists($check->storageDirectory().'/1.pdf');

        $session->getJson("/api/analyses/{$analysis->id}/offer-checks/{$check->id}")
            ->assertOk()
            ->assertJsonPath('check.verdict', 'critical')
            ->assertJsonPath('check.result.pages_total', 3)
            ->assertJsonPath('check.result.documents.1.status', 'missing');
        $session->getJson("/api/analyses/{$analysis->id}/offer-checks")->assertJsonCount(1, 'checks');
        // Status posljednje provjere vidi se i u listi analiza i na pregledu.
        $session->getJson('/api/analyses')->assertJsonPath('items.0.offer_check.verdict', 'critical')->assertJsonPath('items.0.offer_check.status', 'completed');
        $session->getJson('/api/overview')->assertJsonPath('recent.0.offer_check.id', $check->id);
        $this->assertEqualsWithDelta(0.014, $analysis->fresh()->cost_usd, 0.0001);
        $this->assertDatabaseHas('ai_usage_logs', ['task' => 'offer_check', 'user_id' => $user->id, 'analysis_id' => $analysis->id]);
        $session->get("/api/analyses/{$analysis->id}/offer-checks/{$check->id}/files/{$check->files->first()->id}")->assertOk();
    }

    public function test_upload_validation_and_access(): void
    {
        $owner = $this->user(false, 'owner');
        $other = $this->user(false, 'other');
        $analysis = $this->completedAnalysis($owner);
        $url = "/api/analyses/{$analysis->id}/offer-checks";
        $json = ['Accept' => 'application/json'];

        $this->withSession(['user_id' => $other->id])->post($url, [], $json)->assertStatus(422)->assertJsonPath('error', 'no_files');
        $this->withSession(['user_id' => $owner->id])->post($url, [], $json)->assertStatus(422)->assertJsonPath('error', 'no_files');
        $this->withSession(['user_id' => $owner->id])->post($url, ['files' => [UploadedFile::fake()->createWithContent('ponuda.docx', 'PK')]], $json)
            ->assertStatus(422)->assertJsonPath('error', 'unsupported_type');
        $this->withSession(['user_id' => $owner->id])->post($url, ['files' => [UploadedFile::fake()->createWithContent('lazni.pdf', 'nije pdf')]], $json)
            ->assertStatus(422)->assertJsonPath('error', 'unsupported_type');
        $this->withSession(['user_id' => $owner->id])->post($url, ['files' => [$this->pdf('velika.pdf', 601)]], $json)
            ->assertStatus(422)->assertJsonPath('error', 'too_many_pages');

        $pending = TenderAnalysis::create(['user_id' => $owner->id, 'title' => 'U toku', 'status' => 'processing']);
        $this->withSession(['user_id' => $owner->id])->post("/api/analyses/{$pending->id}/offer-checks", ['files' => [$this->pdf()]], $json)
            ->assertStatus(409)->assertJsonPath('error', 'analysis_not_ready');
    }

    public function test_failed_check_can_be_retried_and_deleted_with_files(): void
    {
        $user = $this->user();
        $analysis = $this->completedAnalysis($user);
        $session = $this->withSession(['user_id' => $user->id]);
        $this->ai->failWith = new TenderAiException('overloaded');

        $id = $session->post("/api/analyses/{$analysis->id}/offer-checks", ['files' => [$this->pdf()]], ['Accept' => 'application/json'])->json('check.id');
        $check = OfferCheck::find($id);
        $this->assertSame('failed', $check->status);
        $this->assertStringContainsString('preopterećen', $check->error_message);

        $this->ai->failWith = null;
        $this->ai->offerResponse = $this->response([$this->page(1, '1')], false);
        $session->postJson("/api/analyses/{$analysis->id}/offer-checks/{$id}/retry")->assertOk();
        $this->assertSame('completed', $check->fresh()->status);
        $this->assertSame('critical', $check->fresh()->result['verdict']);

        $dir = $check->storageDirectory();
        $session->deleteJson("/api/analyses/{$analysis->id}/offer-checks/{$id}")->assertOk();
        $this->assertNull(OfferCheck::find($id));
        Storage::disk('local')->assertMissing($dir.'/1.pdf');
    }

    public function test_deleting_analysis_removes_its_offer_checks(): void
    {
        $user = $this->user();
        $analysis = $this->completedAnalysis($user);
        $this->ai->offerResponse = $this->response([$this->page(1, '1')]);
        $session = $this->withSession(['user_id' => $user->id]);
        $id = $session->post("/api/analyses/{$analysis->id}/offer-checks", ['files' => [$this->pdf()]], ['Accept' => 'application/json'])->json('check.id');

        $session->deleteJson("/api/analyses/{$analysis->id}")->assertOk();
        $this->assertNull(OfferCheck::find($id));
        Storage::disk('local')->assertMissing('offer-checks/'.$analysis->id.'/'.$id.'/1.pdf');
    }
}
