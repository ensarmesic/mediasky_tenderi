<?php

namespace Tests\Feature;

use App\Models\TenderAnalysis;
use App\Models\TenderQuestion;
use App\Models\User;
use App\Services\TenderAi\TenderAiClient;
use App\Services\TenderAi\TenderAiException;
use App\Services\TenderAi\TenderAiResult;
use App\Services\TenderAi\TenderAnalysisSchema;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;
use ZipArchive;

class FakeTenderAi implements TenderAiClient
{
    public ?TenderAiException $failWith = null;
    public array $calls = [];

    public function analyze(TenderAnalysis $analysis): TenderAiResult
    {
        $this->calls[] = ['analyze', $analysis->documents()->count()];
        if ($this->failWith) {
            throw $this->failWith;
        }

        return new TenderAiResult(TenderAnalysisSchema::normalize([
            'overview' => ['title' => 'Nabavka uredskog materijala', 'contracting_authority' => 'Općina Test', 'procurement_number' => '01-404-1/26'],
            'executive_summary' => 'Sažetak.',
            'deadlines' => [
                ['kind' => 'submission', 'label' => 'Rok za ponude', 'date_iso' => now()->addDays(10)->toDateString(), 'time' => '10:00', 'description' => '', 'source' => 'TD, str. 2'],
            ],
            'requirements' => [
                ['category' => 'exclusion', 'title' => 'Uvjerenje o nekažnjavanju', 'description' => '', 'mandatory' => true, 'evidence' => 'Original', 'source' => ''],
                ['category' => 'nepoznata', 'title' => 'Reference', 'description' => '', 'mandatory' => true, 'evidence' => '', 'source' => ''],
            ],
            'items' => [
                ['lot' => '1', 'category' => 'Papir', 'item_code' => '1.', 'description' => 'Papir A4', 'unit' => 'kom', 'quantity' => '1.250,5', 'note' => ''],
                ['lot' => '2', 'category' => 'Toneri', 'item_code' => 'A.1', 'description' => 'Toner', 'unit' => 'kom', 'quantity' => 'nema', 'note' => 'HP'],
            ],
            'risks' => [['severity' => 'high', 'title' => 'Kratak rok', 'description' => '', 'recommendation' => '', 'source' => '']],
        ]), 'claude-opus-5-5', 1000, 200);
    }

    public function answer(TenderAnalysis $analysis, TenderQuestion $question, array $history): TenderAiResult
    {
        $this->calls[] = ['answer', $question->question, count($history)];

        return new TenderAiResult('Odgovor na: '.$question->question, 'claude-opus-5-5', 50, 10);
    }

    public function assess(TenderAnalysis $analysis, array $company): TenderAiResult
    {
        $this->calls[] = ['assess', $company['today'] ?? null, count($company['references'] ?? [])];

        return new TenderAiResult(TenderAnalysisSchema::normalizeAssessment([
            'verdict' => 'conditional', 'score' => 140, 'summary' => 'Uslovi se mogu ispuniti.',
            'requirement_checks' => [['requirement' => 'Reference', 'status' => 'likely_met', 'reason' => 'Ugovor 75.000 KM', 'action' => 'Pribaviti potvrdu']],
            'next_steps' => ['Naručiti uvjerenje UIO'],
        ]), 'claude-opus-5-5', 300, 100);
    }

    public function draft(TenderAnalysis $analysis, string $kind, string $instructions, array $company): TenderAiResult
    {
        $this->calls[] = ['draft', $kind, $instructions];

        return new TenderAiResult("ZAHTJEV ZA POJAŠNJENJE\n1. Pitanje & odgovor", 'claude-opus-5-5', 400, 120);
    }

    public function forgetDocuments(TenderAnalysis $analysis): void
    {
        $this->calls[] = ['forget', $analysis->id];
    }

    /** Odgovor kakav vraća Claude za provjeru ponude (prije OfferCheckSchema::finalize). */
    public array $offerResponse = [];

    public function checkOffer(\App\Models\OfferCheck $check, array $context): TenderAiResult
    {
        $this->calls[] = ['checkOffer', $check->files()->count(), $context];
        if ($this->failWith) {
            throw $this->failWith;
        }

        return new TenderAiResult(\App\Services\TenderAi\OfferCheckSchema::finalize($this->offerResponse), 'claude-sonnet-5-5', 3000, 800, 0.014);
    }

    /** Odgovor kakav vraća Claude za izdvajanje obrazaca (prije FormTemplates::normalize). */
    public array $formsResponse = ['forms' => [], 'notes' => ''];

    public function extractForms(TenderAnalysis $analysis): TenderAiResult
    {
        $this->calls[] = ['extractForms', $analysis->id];
        if ($this->failWith) {
            throw $this->failWith;
        }

        return new TenderAiResult(\App\Services\Offers\FormTemplates::normalize($this->formsResponse), 'claude-sonnet-5-5', 5000, 3000, 0.04);
    }

    /** Odgovor kakav vraća Claude za zapisnik o otvaranju (prije OpeningRecordSchema::finalize). */
    public array $openingResponse = ['opening_date_iso' => '', 'bidders' => [], 'notes' => ''];

    public function readOpening(TenderAnalysis $analysis, array $company): TenderAiResult
    {
        $this->calls[] = ['readOpening', $analysis->openingDocuments()->count()];
        if ($this->failWith) {
            throw $this->failWith;
        }

        return new TenderAiResult(\App\Services\TenderAi\OpeningRecordSchema::finalize($this->openingResponse, $company), 'claude-sonnet-5-5', 2000, 400, 0.01);
    }

    public function forgetFiles(array $files): void
    {
        $this->calls[] = ['forgetFiles', count($files)];
    }
}

class TenderAnalysisApiTest extends TestCase
{
    use RefreshDatabase;

    private FakeTenderAi $ai;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        $this->ai = new FakeTenderAi();
        $this->app->instance(TenderAiClient::class, $this->ai);
        // Ovi testovi provjeravaju tačan redoslijed AI poziva; automatsko izdvajanje obrazaca ima svoj test.
        config(['services.anthropic.auto_forms' => false]);
    }

    private function user(bool $admin = false, string $name = 'tester'): User
    {
        return User::create(['name' => $name, 'username' => $name, 'email' => $name.'@test.local', 'password' => 'secret1', 'is_admin' => $admin, 'is_active' => true]);
    }

    private function pdf(string $name = 'tender.pdf'): UploadedFile
    {
        return UploadedFile::fake()->createWithContent($name, "%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");
    }

    private function docx(string $name = 'specifikacija.docx'): UploadedFile
    {
        $path = tempnam(sys_get_temp_dir(), 'docx');
        $zip = new ZipArchive();
        $zip->open($path, ZipArchive::OVERWRITE);
        $zip->addFromString('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
            .'<w:p><w:r><w:t>Tehnička specifikacija</w:t></w:r></w:p>'
            .'<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Stavka</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Količina</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
            .'</w:body></w:document>');
        $zip->close();

        return new UploadedFile($path, $name, null, null, true);
    }

    private function upload(User $user, array $files)
    {
        return $this->withSession(['user_id' => $user->id])->post('/api/analyses', ['files' => $files], ['Accept' => 'application/json']);
    }

    public function test_guest_cannot_use_analysis_api(): void
    {
        $this->getJson('/api/analyses')->assertUnauthorized();
        $this->getJson('/api/overview')->assertUnauthorized();
        $this->postJson('/api/analyses')->assertUnauthorized();
    }

    public function test_upload_runs_analysis_and_returns_structured_result(): void
    {
        $user = $this->user();
        $response = $this->upload($user, [$this->pdf(), $this->docx()])->assertCreated();
        $id = $response->json('id');

        $this->assertSame([['analyze', 2]], $this->ai->calls);

        $analysis = TenderAnalysis::findOrFail($id);
        $this->assertSame('completed', $analysis->status);
        $this->assertSame('Nabavka uredskog materijala', $analysis->title);
        $this->assertSame(now()->addDays(10)->toDateString(), $analysis->submission_deadline->toDateString());
        Storage::disk('local')->assertExists("tenders/{$id}/2.docx.txt");
        $this->assertStringContainsString('| Stavka | Količina |', Storage::disk('local')->get("tenders/{$id}/2.docx.txt"));

        $show = $this->withSession(['user_id' => $user->id])->getJson("/api/analyses/{$id}")->assertOk();
        $show->assertJsonPath('analysis.status', 'completed')
            ->assertJsonPath('analysis.requirements_total', 2)
            ->assertJsonPath('analysis.high_risks', 1)
            ->assertJsonPath('analysis.result.requirements.1.category', 'other')
            ->assertJsonPath('analysis.result.overview.lots', [])
            ->assertJsonCount(2, 'documents')
            ->assertJsonMissingPath('documents.0.path');

        $this->withSession(['user_id' => $user->id])->getJson('/api/overview')
            ->assertOk()
            ->assertJsonPath('counts.total', 1)
            ->assertJsonPath('counts.upcoming_deadlines', 1)
            ->assertJsonPath('upcoming.0.id', $id);
    }

    public function test_invalid_uploads_are_rejected_with_clear_message(): void
    {
        $user = $this->user();
        $this->upload($user, [])->assertStatus(422)->assertJsonPath('error', 'no_files');
        $this->upload($user, [UploadedFile::fake()->createWithContent('stari.doc', 'x')])->assertStatus(422)->assertJsonPath('error', 'legacy_format');
        $this->upload($user, [UploadedFile::fake()->createWithContent('slika.png', 'x')])->assertStatus(422)->assertJsonPath('error', 'unsupported_type');
        $this->upload($user, [UploadedFile::fake()->createWithContent('lazni.pdf', 'nije pdf')])->assertStatus(422)->assertJsonPath('error', 'invalid_file');
        $this->upload($user, [UploadedFile::fake()->createWithContent('prazno.txt', "   \n ")])->assertStatus(422)->assertJsonPath('error', 'empty_document');
        $this->assertSame(0, TenderAnalysis::count());
        $this->assertSame([], $this->ai->calls);
    }

    public function test_ai_failure_is_stored_and_retry_works(): void
    {
        $user = $this->user();
        $this->ai->failWith = new TenderAiException('rate_limited');
        $id = $this->upload($user, [$this->pdf()])->assertCreated()->json('id');

        $this->withSession(['user_id' => $user->id])->getJson("/api/analyses/{$id}")
            ->assertJsonPath('analysis.status', 'failed')
            ->assertJsonPath('analysis.error_message', TenderAiException::messageFor('rate_limited'));

        $this->ai->failWith = null;
        $this->withSession(['user_id' => $user->id])->postJson("/api/analyses/{$id}/retry")->assertOk();
        $this->assertSame('completed', TenderAnalysis::findOrFail($id)->status);
    }

    public function test_users_only_see_their_own_analyses_and_admin_sees_all(): void
    {
        $owner = $this->user(false, 'vlasnik');
        $other = $this->user(false, 'drugi');
        $admin = $this->user(true, 'admin');
        $id = $this->upload($owner, [$this->pdf()])->json('id');

        $this->withSession(['user_id' => $other->id])->getJson("/api/analyses/{$id}")->assertNotFound();
        $this->withSession(['user_id' => $other->id])->deleteJson("/api/analyses/{$id}")->assertNotFound();
        $this->withSession(['user_id' => $other->id])->getJson('/api/analyses')->assertJsonCount(0, 'items');
        $this->withSession(['user_id' => $admin->id])->getJson('/api/analyses')->assertJsonCount(1, 'items')->assertJsonPath('items.0.owner', 'vlasnik');
        $this->withSession(['user_id' => $admin->id])->getJson("/api/analyses/{$id}")->assertOk();
    }

    public function test_checklist_progress_is_saved_and_validated(): void
    {
        $user = $this->user();
        $id = $this->upload($user, [$this->pdf()])->json('id');
        $session = $this->withSession(['user_id' => $user->id]);

        $progress = $session->putJson("/api/analyses/{$id}/progress", ['section' => 'requirements', 'index' => 0, 'done' => true, 'note' => 'Naručeno u sudu'])
            ->assertOk()->json('progress');
        $this->assertTrue($progress['requirements.0']['done']);
        $this->assertSame('Naručeno u sudu', $progress['requirements.0']['note']);
        $session->getJson("/api/analyses/{$id}")->assertJsonPath('analysis.requirements_done', 1);
        $session->putJson("/api/analyses/{$id}/progress", ['section' => 'requirements', 'index' => 9, 'done' => true])->assertStatus(422);
        $session->putJson("/api/analyses/{$id}/progress", ['section' => 'result', 'index' => 0, 'done' => true])->assertStatus(422);
        $session->putJson("/api/analyses/{$id}/progress", ['section' => 'requirements', 'index' => 0, 'done' => false, 'note' => ''])
            ->assertOk()->assertJsonPath('progress', []);
    }

    public function test_questions_are_answered_with_history(): void
    {
        $user = $this->user();
        $id = $this->upload($user, [$this->pdf()])->json('id');
        $session = $this->withSession(['user_id' => $user->id]);

        $session->postJson("/api/analyses/{$id}/questions", ['question' => 'Koliki je rok?'])->assertCreated();
        $session->postJson("/api/analyses/{$id}/questions", ['question' => 'A garancija?'])->assertCreated();
        $session->postJson("/api/analyses/{$id}/questions", ['question' => 'x'])->assertStatus(422);

        $session->getJson("/api/analyses/{$id}/questions")
            ->assertJsonCount(2, 'items')
            ->assertJsonPath('items.1.answer', 'Odgovor na: A garancija?')
            ->assertJsonPath('items.1.status', 'completed');
        $this->assertSame(['answer', 'A garancija?', 1], $this->ai->calls[2]);
    }

    public function test_items_are_converted_for_calculator_import(): void
    {
        $user = $this->user();
        $id = $this->upload($user, [$this->pdf()])->json('id');
        $session = $this->withSession(['user_id' => $user->id]);

        $session->getJson("/api/analyses/{$id}/calculator-import")
            ->assertOk()
            ->assertJsonPath('rows.0.category', 'Lot 1 – Papir')
            ->assertJsonPath('rows.0.itemCode', '1')
            ->assertJsonPath('rows.0.qty', '1250.5')
            ->assertJsonPath('rows.1.itemCode', '')
            ->assertJsonPath('rows.1.description', '[A.1] Toner')
            ->assertJsonPath('rows.1.qty', '1')
            ->assertJsonPath('rows.1.description2', 'HP');

        $session->getJson("/api/analyses/{$id}/calculator-import?lot=2")->assertJsonCount(1, 'rows')->assertJsonPath('rows.0.category', 'Toneri');
        $session->getJson("/api/analyses/{$id}/calculator-import?lot=9")->assertStatus(422);
    }

    public function test_delete_removes_files_and_remote_documents(): void
    {
        $user = $this->user();
        $id = $this->upload($user, [$this->pdf()])->json('id');
        Storage::disk('local')->assertExists("tenders/{$id}/1.pdf");

        $this->withSession(['user_id' => $user->id])->get("/api/analyses/{$id}/documents/1", ['Accept' => 'application/json'])->assertOk();
        $this->withSession(['user_id' => $user->id])->deleteJson("/api/analyses/{$id}")->assertOk();

        Storage::disk('local')->assertMissing("tenders/{$id}/1.pdf");
        $this->assertNull(TenderAnalysis::find($id));
        $this->assertContains(['forget', $id], $this->ai->calls);
    }

    public function test_assessment_drafts_and_pipeline(): void
    {
        $user = $this->user();
        $id = $this->upload($user, [$this->pdf()])->json('id');
        $session = $this->withSession(['user_id' => $user->id]);
        \App\Models\CompanyReference::create(['client' => 'Grad', 'subject' => 'Kanal', 'contract_type' => 'works', 'value' => 75000]);

        $session->postJson("/api/analyses/{$id}/assessment")->assertOk();
        $this->assertSame(['assess', now()->toDateString(), 1], $this->ai->calls[1]);
        $show = $session->getJson("/api/analyses/{$id}")->assertOk();
        $show->assertJsonPath('analysis.assessment_status', 'completed')
            ->assertJsonPath('analysis.assessment.verdict', 'conditional')
            ->assertJsonPath('analysis.assessment.score', 100)
            ->assertJsonPath('analysis.assessment.requirement_checks.0.status', 'likely_met')
            ->assertJsonPath('analysis.verdict', 'conditional');

        $session->postJson("/api/analyses/{$id}/drafts", ['kind' => 'nepoznato'])->assertStatus(422);
        $draft = $session->postJson("/api/analyses/{$id}/drafts", ['kind' => 'clarification', 'instructions' => 'Pitati za rok'])->assertCreated();
        $draftId = $draft->json('draft.id');
        $this->assertSame(['draft', 'clarification', 'Pitati za rok'], $this->ai->calls[2]);
        $session->getJson("/api/analyses/{$id}/drafts")->assertJsonPath('items.0.status', 'completed')->assertJsonPath('items.0.kind_label', 'Zahtjev za pojašnjenje tenderske dokumentacije');
        $session->putJson("/api/analyses/{$id}/drafts/{$draftId}", ['content' => 'Uređen tekst'])->assertOk()->assertJsonPath('draft.content', 'Uređen tekst');
        $docx = $session->get("/api/analyses/{$id}/drafts/{$draftId}/docx")->assertOk();
        $this->assertStringStartsWith('PK', $docx->baseResponse->getFile()->getContent());
        $session->deleteJson("/api/analyses/{$id}/drafts/{$draftId}")->assertOk();
        $session->getJson("/api/analyses/{$id}/drafts")->assertJsonCount(0, 'items');

        $session->putJson("/api/analyses/{$id}/pipeline", ['pipeline_status' => 'nesto'])->assertStatus(422);
        $session->putJson("/api/analyses/{$id}/pipeline", ['pipeline_status' => 'won', 'offer_value' => '48250.5', 'pipeline_note' => 'Potpisan ugovor'])
            ->assertOk()->assertJsonPath('analysis.pipeline_status', 'won')->assertJsonPath('analysis.offer_value', 48250.5);
    }

    public function test_schema_normalization_fills_missing_fields(): void
    {
        $result = TenderAnalysisSchema::normalize(['risks' => [['severity' => 'kritično']], 'items' => 'nije lista']);
        $this->assertSame('low', $result['risks'][0]['severity']);
        $this->assertSame('', $result['risks'][0]['title']);
        $this->assertSame([], $result['items']);
        $this->assertSame('', $result['overview']['title']);
        $this->assertNull(TenderAnalysisSchema::submissionDeadline(['deadlines' => [['kind' => 'submission', 'date_iso' => '2026-02-31']]]));
    }
}
