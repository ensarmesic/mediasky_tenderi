<?php

namespace Tests\Feature;

use App\Models\CompanyProfile;
use App\Models\CompanyReference;
use App\Models\TenderAnalysis;
use App\Models\User;
use App\Services\TenderAi\OpeningRecordSchema;
use App\Services\TenderAi\TenderAiClient;
use App\Services\TenderAi\TenderAiException;
use App\Services\TenderAi\TenderAnalysisSchema;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

require_once __DIR__.'/TenderAnalysisApiTest.php';

/** Izmjene TD, backup, zapisnik o otvaranju, kalendar, automatska referenca i zaduženja. */
class TeamFeaturesTest extends TestCase
{
    use RefreshDatabase;

    private FakeTenderAi $ai;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        $this->ai = new FakeTenderAi();
        $this->app->instance(TenderAiClient::class, $this->ai);
        config(['services.anthropic.auto_forms' => false]);
        CompanyProfile::create(['data' => ['name' => 'Media Sky d.o.o. Živinice', 'short_name' => 'Media Sky', 'id_number' => '4218000000000']]);
    }

    private function user(string $username, bool $admin = false): User
    {
        return User::create(['name' => ucfirst($username), 'username' => $username, 'email' => $username.'@test.local', 'password' => 'secret12', 'is_admin' => $admin, 'is_active' => true]);
    }

    private function completed(User $user, array $result = []): TenderAnalysis
    {
        $analysis = TenderAnalysis::create(['user_id' => $user->id, 'title' => 'Vodovod Babice', 'status' => 'completed']);
        $analysis->forceFill(['result' => TenderAnalysisSchema::normalize($result + [
            'overview' => ['title' => 'Vodovod Babice', 'contracting_authority' => 'Grad Lukavac', 'procurement_number' => '06-11-3420/26', 'procurement_type' => 'Radovi', 'delivery_location' => 'MZ Babice'],
            'deadlines' => [['kind' => 'submission', 'label' => 'Rok za ponude', 'date_iso' => now()->addDays(5)->toDateString(), 'time' => '10:30', 'description' => '', 'source' => '']],
            'requirements' => [['category' => 'technical_professional', 'title' => 'Reference', 'description' => '', 'mandatory' => true, 'evidence' => '', 'source' => '']],
        ])])->save();

        return $analysis;
    }

    private function pdf(string $name = 'dokument.pdf'): UploadedFile
    {
        return UploadedFile::fake()->createWithContent($name, "%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n%%EOF");
    }

    /* ---------------------------------------------------------------- 1. izmjene TD */

    public function test_amendment_reanalyzes_shows_changes_and_keeps_checked_items(): void
    {
        $user = $this->user('ana');
        $analysis = $this->completed($user);
        $analysis->forceFill(['progress' => ['requirements.0' => ['done' => true, 'note' => 'Prikupljeno', 'by' => 'ana', 'at' => now()->toIso8601String()]]])->save();
        $session = $this->withSession(['user_id' => $user->id]);

        $session->post("/api/analyses/{$analysis->id}/amendments", ['files' => [$this->pdf('Izmjena TD.pdf')]], ['Accept' => 'application/json'])->assertOk();

        $fresh = $analysis->fresh();
        $this->assertSame('completed', $fresh->status);
        $this->assertNull($fresh->previous_result);
        // "Reference" je u novom rezultatu na drugom mjestu: oznaka je prenesena.
        $this->assertSame('Reference', $fresh->result['requirements'][1]['title']);
        $this->assertTrue($fresh->progress['requirements.1']['done']);
        $this->assertArrayNotHasKey('requirements.0', $fresh->progress);

        $revision = $fresh->revisions[0];
        $this->assertSame(['Izmjena TD.pdf'], $revision['documents']);
        $titles = array_column($revision['changes'], 'title');
        $this->assertContains('Uslov dodan: Uvjerenje o nekažnjavanju', $titles);
        $this->assertContains('Rok za ponude', $titles);

        $session->getJson("/api/analyses/{$analysis->id}")->assertJsonPath('analysis.revisions.0.documents.0', 'Izmjena TD.pdf')
            ->assertJsonPath('documents.0.role', 'amendment');
    }

    public function test_failed_amendment_keeps_previous_analysis(): void
    {
        $user = $this->user('ana');
        $analysis = $this->completed($user);
        $before = $analysis->result;
        $this->ai->failWith = new TenderAiException('overloaded');

        $this->withSession(['user_id' => $user->id])->post("/api/analyses/{$analysis->id}/amendments", ['files' => [$this->pdf()]], ['Accept' => 'application/json'])->assertOk();

        $fresh = $analysis->fresh();
        $this->assertSame('completed', $fresh->status);
        $this->assertSame('amendment_failed', $fresh->error_code);
        $this->assertSame($before, $fresh->result);
        $this->assertNull($fresh->previous_result);
    }

    /* ---------------------------------------------------------------- 2. backup */

    public function test_admin_can_create_list_and_download_backups(): void
    {
        $admin = $this->user('admin', true);
        $user = $this->user('ana');

        $this->withSession(['user_id' => $user->id])->postJson('/api/account/backups')->assertForbidden();
        $created = $this->withSession(['user_id' => $admin->id])->postJson('/api/account/backups', ['files' => true])->assertOk()->json();
        $this->assertCount(2, $created['created']);
        $this->assertMatchesRegularExpression('/^baza-\d{8}-\d{6}\.sqlite\.gz$/', $created['created'][0]);
        $this->assertStringStartsWith('dokumenti-', $created['created'][1]);

        $this->withSession(['user_id' => $admin->id])->getJson('/api/account/backups')->assertOk()->assertJsonCount(2, 'items');
        $this->withSession(['user_id' => $admin->id])->get('/api/account/backups/'.$created['created'][0])->assertOk();
        $this->withSession(['user_id' => $admin->id])->get('/api/account/backups/..env')->assertNotFound();
    }

    /* ---------------------------------------------------------------- 3. zapisnik o otvaranju */

    public function test_opening_record_ranks_bidders_and_finds_our_offer(): void
    {
        $user = $this->user('ana');
        $analysis = $this->completed($user);
        $this->ai->openingResponse = ['opening_date_iso' => '2026-12-08', 'notes' => '', 'bidders' => [
            ['name' => 'Gradnja Plus d.o.o.', 'id_number' => '4200000000001', 'lot' => '', 'price_net' => '370.000,00', 'discount' => '', 'price_after_discount' => '', 'price_gross' => '432.900,00', 'note' => ''],
            ['name' => 'MEDIA SKY d.o.o.', 'id_number' => '4218000000000', 'lot' => '', 'price_net' => '389.500,00', 'discount' => '', 'price_after_discount' => '', 'price_gross' => '', 'note' => ''],
            ['name' => 'Hidro Tim', 'id_number' => '', 'lot' => '', 'price_net' => '401.200,50', 'discount' => '2%', 'price_after_discount' => '393.176,49', 'price_gross' => '', 'note' => ''],
        ]];
        $session = $this->withSession(['user_id' => $user->id]);

        $session->post("/api/analyses/{$analysis->id}/opening", ['files' => [$this->pdf('Zapisnik.pdf')]], ['Accept' => 'application/json'])->assertOk();
        $lot = $analysis->fresh()->opening_record['lots'][0];
        $this->assertSame(3, $lot['count']);
        $this->assertSame(2, $lot['our_rank']);
        $this->assertEqualsWithDelta(19500.0, $lot['our_diff'], 0.01);
        $this->assertSame('Hidro Tim', $lot['bidders'][2]['name']);
        $this->assertEqualsWithDelta(393176.49, $lot['bidders'][2]['price'], 0.01);
        // Zapisnik ne ulazi u dokumentaciju za analizu.
        $this->assertSame(0, $analysis->documents()->where('role', 'opening')->count());

        $competitors = $session->getJson('/api/competitors')->assertOk()->json();
        $this->assertSame(['lots' => 1, 'lowest' => 0], $competitors['our']);
        $this->assertSame('Gradnja Plus d.o.o.', $competitors['competitors'][0]['name']);
        $this->assertSame(1, $competitors['competitors'][0]['lowest']);
        $this->assertEqualsWithDelta(-5.01, $competitors['competitors'][0]['avg_vs_ours_pct'], 0.01);

        $session->deleteJson("/api/analyses/{$analysis->id}/opening")->assertOk();
        $this->assertNull($analysis->fresh()->opening_record);
    }

    public function test_money_and_name_helpers(): void
    {
        $this->assertSame(389500.0, OpeningRecordSchema::money('389.500,00 KM'));
        $this->assertSame(1250.5, OpeningRecordSchema::money('1.250,50'));
        $this->assertNull(OpeningRecordSchema::money('-'));
        $this->assertSame('media sky zivinice', OpeningRecordSchema::nameKey('"Media Sky" d.o.o. Živinice'));
    }

    /* ---------------------------------------------------------------- 4. kalendar */

    public function test_calendar_feed_with_deadlines_and_private_link(): void
    {
        $user = $this->user('ana');
        $this->completed($user);
        $session = $this->withSession(['user_id' => $user->id]);

        $url = $session->getJson('/api/account/calendar')->assertOk()->json('url');
        $this->assertMatchesRegularExpression('#/kalendar/[A-Za-z0-9]{48}\.ics$#', $url);
        $path = parse_url($url, PHP_URL_PATH);

        $ics = $this->get($path)->assertOk()->assertHeader('Content-Type', 'text/calendar; charset=utf-8')->getContent();
        $this->assertStringContainsString("BEGIN:VCALENDAR\r\n", $ics);
        $this->assertStringContainsString('SUMMARY:ROK ZA PONUDE: Rok za ponude – Vodovod Babice', $ics);
        $this->assertStringContainsString('DTSTART;TZID=Europe/Sarajevo:'.str_replace('-', '', now()->addDays(5)->toDateString()).'T103000', $ics);
        $this->assertStringContainsString('BEGIN:VALARM', $ics);
        foreach (explode("\r\n", $ics) as $line) {
            $this->assertLessThanOrEqual(75, strlen($line));
        }

        $newUrl = $session->postJson('/api/account/calendar/reset')->assertOk()->json('url');
        $this->assertNotSame($url, $newUrl);
        $this->get($path)->assertNotFound();
        $this->get('/kalendar/'.str_repeat('x', 48).'.ics')->assertNotFound();
    }

    /* ---------------------------------------------------------------- 5. automatska referenca */

    public function test_won_tender_becomes_company_reference_once(): void
    {
        $user = $this->user('ana');
        $analysis = $this->completed($user);
        $session = $this->withSession(['user_id' => $user->id]);

        $id = $session->putJson("/api/analyses/{$analysis->id}/pipeline", ['pipeline_status' => 'won', 'offer_value' => 389500])->assertOk()->json('reference_created');
        $reference = CompanyReference::find($id);
        $this->assertSame($analysis->id, $reference->analysis_id);
        $this->assertSame('Grad Lukavac', $reference->client);
        $this->assertSame('Vodovod Babice', $reference->subject);
        $this->assertSame('works', $reference->contract_type);
        $this->assertSame(389500.0, $reference->value);

        $session->putJson("/api/analyses/{$analysis->id}/pipeline", ['pipeline_status' => 'submitted'])->assertOk();
        $session->putJson("/api/analyses/{$analysis->id}/pipeline", ['pipeline_status' => 'won'])->assertOk()->assertJsonPath('reference_created', null);
        $this->assertSame(1, CompanyReference::count());
    }

    /* ---------------------------------------------------------------- 6. zaduženja */

    public function test_assignments_give_access_and_show_in_tasks_and_calendar(): void
    {
        $owner = $this->user('ana');
        $colleague = $this->user('ivo');
        $other = $this->user('mia');
        $analysis = $this->completed($owner);
        $due = now()->addDays(2)->toDateString();
        $session = $this->withSession(['user_id' => $owner->id]);

        $session->getJson('/api/account/team')->assertOk()->assertJsonCount(3, 'users');
        $session->putJson("/api/analyses/{$analysis->id}/progress", ['section' => 'requirements', 'index' => 0, 'assignee_id' => 999])->assertStatus(422);
        $saved = $session->putJson("/api/analyses/{$analysis->id}/progress", ['section' => 'requirements', 'index' => 0, 'assignee_id' => $colleague->id, 'due' => $due])
            ->assertOk()->json('progress');
        $this->assertSame($colleague->id, $saved['requirements.0']['assignee_id']);
        $this->assertSame($due, $saved['requirements.0']['due']);

        // Zaduženi kolega vidi analizu i svoje zaduženje; drugi korisnik ne vidi ništa.
        $this->withSession(['user_id' => $colleague->id])->getJson("/api/analyses/{$analysis->id}")->assertOk();
        $this->withSession(['user_id' => $other->id])->getJson("/api/analyses/{$analysis->id}")->assertNotFound();
        $this->withSession(['user_id' => $colleague->id])->getJson('/api/account/tasks')->assertOk()
            ->assertJsonPath('tasks.0.title', 'Reference')->assertJsonPath('tasks.0.due', $due);
        $this->withSession(['user_id' => $other->id])->getJson('/api/account/tasks')->assertJsonCount(0, 'tasks');

        $token = parse_url($this->withSession(['user_id' => $colleague->id])->getJson('/api/account/calendar')->json('url'), PHP_URL_PATH);
        $this->assertStringContainsString('SUMMARY:Zaduženje: Reference – Vodovod Babice', $this->get($token)->getContent());

        // Kad je urađeno, nestaje iz zaduženja; bilješka i zaduženje ostaju sačuvani.
        $this->withSession(['user_id' => $colleague->id])->putJson("/api/analyses/{$analysis->id}/progress", ['section' => 'requirements', 'index' => 0, 'done' => true])->assertOk();
        $this->assertSame($colleague->id, $analysis->fresh()->progress['requirements.0']['assignee_id']);
        $this->withSession(['user_id' => $colleague->id])->getJson('/api/account/tasks')->assertJsonCount(0, 'tasks');
    }
}
