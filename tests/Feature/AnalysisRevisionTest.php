<?php

namespace Tests\Feature;

use App\Jobs\AnalyzeTenderJob;
use App\Models\TenderAnalysis;
use App\Models\User;
use App\Services\TenderAi\AnalysisRevision;
use App\Services\TenderAi\TenderAiClient;
use App\Services\TenderAi\TenderAiResult;
use App\Services\TenderAi\TenderAnalysisSchema;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Izmjena TD: Claude vraća samo razlike, a ništa iz dosadašnje analize se ne smije tiho izgubiti. */
class AnalysisRevisionTest extends TestCase
{
    use RefreshDatabase;

    private function previous(): array
    {
        $requirement = fn (string $title, string $category = 'formal') => ['category' => $category, 'title' => $title, 'description' => "Opis: {$title}", 'mandatory' => true, 'evidence' => 'Dokaz', 'evidence_stage' => 'with_offer', 'source' => 'TD, str. 5'];

        return TenderAnalysisSchema::normalize([
            'overview' => ['title' => 'Vodovod', 'estimated_value' => '390.194,00 KM'],
            'executive_summary' => 'Stari sažetak.',
            'deadlines' => [['kind' => 'submission', 'label' => 'Rok za ponude', 'date_iso' => '2026-12-08', 'time' => '10:30']],
            'requirements' => [$requirement('Čvrst uvez'), $requirement('Numeracija stranica'), $requirement('Cijevi PE 100', 'technical_specification'), $requirement('Booster stanice', 'technical_specification')],
            'required_documents' => [['name' => 'Dinamički plan', 'stage' => 'after_award'], ['name' => 'Obrazac za cijenu', 'stage' => 'with_offer']],
            'items' => [
                ['category' => 'Pripremni', 'item_code' => 'I.1', 'description' => 'Priprema gradilišta', 'unit' => 'Pauš.', 'quantity' => '1'],
                ['category' => 'Betonski', 'item_code' => 'III.1', 'description' => 'Beton MB30', 'unit' => 'm3', 'quantity' => '31.25'],
                ['category' => 'Ostali', 'item_code' => 'V.1', 'description' => 'Stara stavka', 'unit' => 'kom', 'quantity' => '2'],
            ],
            'risks' => [['severity' => 'high', 'title' => 'Nema specifikacije booster stanica', 'description' => 'x']],
            'notes' => ['Prva napomena', 'Druga napomena'],
        ]);
    }

    private function delta(array $sections = [], array $items = ['replaced' => false, 'list' => []], array $more = []): array
    {
        return $more + ['overview' => [], 'executive_summary' => 'Novi sažetak.', 'sections' => $sections, 'items' => $items, 'notes' => ['add' => [], 'remove' => []]];
    }

    public function test_everything_not_mentioned_stays_exactly_the_same(): void
    {
        $previous = $this->previous();
        $result = AnalysisRevision::apply($previous, $this->delta());

        $this->assertSame([], $result['changes']);
        $this->assertSame('Novi sažetak.', $result['content']['executive_summary']);
        $this->assertSame(['executive_summary' => 'Stari sažetak.'] + $previous, ['executive_summary' => 'Stari sažetak.'] + $result['content']);
    }

    public function test_updates_additions_and_justified_removals(): void
    {
        $result = AnalysisRevision::apply($this->previous(), $this->delta([
            'deadlines' => ['update' => [['id' => 'T1', 'date_iso' => '2026-12-15', 'reason' => 'Izmjena']]],
            'requirements' => [
                'update' => [['id' => 'U4', 'description' => 'Hydro Solo-E CRE 5-9 UM', 'reason' => 'Navedeni su tipovi pumpi'], ['id' => 'U99', 'title' => 'Ne postoji']],
                'add' => [['category' => 'technical_specification', 'title' => 'Upozoravajuća traka', 'description' => 'PVC', 'reason' => 'Nova stavka II.4'], ['title' => 'čvrst  uvez', 'description' => 'Opis: Čvrst uvez']],
                // Bez razloga i za nepoznatu oznaku se ništa ne uklanja.
                'remove' => [['id' => 'U1'], ['id' => 'U2', 'reason' => ' '], ['id' => 'X3', 'reason' => 'nešto']],
            ],
            'risks' => ['remove' => [['id' => 'R1', 'reason' => 'Izmjena sadrži specifikaciju']]],
        ]));

        $this->assertSame(['Čvrst uvez', 'Numeracija stranica', 'Cijevi PE 100', 'Booster stanice', 'Upozoravajuća traka'], array_column($result['content']['requirements'], 'title'));
        $this->assertSame('Hydro Solo-E CRE 5-9 UM', $result['content']['requirements'][3]['description']);
        $this->assertSame('Dokaz', $result['content']['requirements'][3]['evidence']);
        $this->assertTrue($result['content']['requirements'][4]['mandatory']);
        $this->assertCount(2, $result['content']['required_documents']);
        $this->assertSame([], $result['content']['risks']);

        $this->assertSame(['Rok za ponude', 'Uslov promijenjen: Booster stanice', 'Uslov dodan: Upozoravajuća traka', 'Riješen rizik: Nema specifikacije booster stanica'], array_column($result['changes'], 'title'));
        $this->assertSame(['08.12.2026. 10:30', '15.12.2026. 10:30'], [$result['changes'][0]['before'], $result['changes'][0]['after']]);
    }

    public function test_replaced_bill_of_quantities_keeps_references_and_reports_quantities(): void
    {
        $chapter = array_map(fn ($n) => ['category' => 'Objekat', 'item_code' => "VII.{$n}", 'description' => "Stavka {$n}", 'unit' => 'm2', 'quantity' => '1'], range(1, 6));
        $result = AnalysisRevision::apply($this->previous(), $this->delta([], ['replaced' => true, 'list' => [
            ['ref' => 'S1', 'unit' => 'paušal', 'quantity' => 1],
            ['category' => 'Pripremni', 'item_code' => 'I.2', 'description' => 'Informativna tabla', 'unit' => 'Pauš.', 'quantity' => '1'],
            ['ref' => 'S2', 'quantity' => '99,0'],
            ...$chapter,
        ], 'removed' => [['id' => 'S3', 'reason' => 'Nema je u novom obrascu']]]));

        $items = $result['content']['items'];
        $this->assertCount(9, $items);
        $this->assertSame(['Beton MB30', 'm3'], [$items[2]['description'], $items[2]['unit']]);
        $this->assertEqualsWithDelta(99, (float) $items[2]['quantity'], 0.001);
        $this->assertSame('Predmjer: 3 → 9 stavki, 7 novih, 1 uklonjenih, 1 s promijenjenom količinom', $result['changes'][0]['title']);
        $this->assertSame(['III.1 Beton MB30', 'Nova stavka: I.2 Informativna tabla', 'Novo u predmjeru: Objekat', 'Uklonjena stavka: V.1 Stara stavka'], array_column(array_slice($result['changes'], 1), 'title'));

        // Stavka koju odgovor preskoči ostaje na svom mjestu, uz napomenu; ponovljena oznaka je novi red.
        $partial = AnalysisRevision::apply($this->previous(), $this->delta([], ['replaced' => true, 'list' => [['ref' => 'S1'], ['ref' => 'S3'], ['ref' => 'S3', 'quantity' => '7']], 'removed' => [['id' => 'S2']]]));
        $this->assertSame(['I.1', 'III.1', 'V.1', 'V.1'], array_column($partial['content']['items'], 'item_code'));
        $this->assertStringContainsString('Nije potvrđena', $partial['content']['items'][1]['note']);
        $this->assertSame('Provjeriti: III.1 Beton MB30', $partial['changes'][1]['title']);

        // Prazan "novi" predmjer ne briše postojeći.
        $this->assertCount(3, AnalysisRevision::apply($this->previous(), $this->delta([], ['replaced' => true, 'list' => []]))['content']['items']);
    }

    public function test_unusable_answer_is_rejected(): void
    {
        $this->assertNull(AnalysisRevision::apply($this->previous(), []));
        $this->assertNull(AnalysisRevision::apply($this->previous(), ['overview' => ['title' => 'x']]));
    }

    public function test_job_keeps_checklist_and_reopens_changed_item(): void
    {
        $user = User::create(['name' => 'Ana', 'username' => 'ana', 'email' => 'ana@test.local', 'password' => 'secret12', 'is_admin' => false, 'is_active' => true]);
        $analysis = TenderAnalysis::create(['user_id' => $user->id, 'title' => 'Vodovod', 'status' => 'queued']);
        $done = fn (string $note) => ['done' => true, 'note' => $note, 'by' => 'ana', 'assignee_id' => $user->id];
        $analysis->forceFill(['result' => $this->previous(), 'previous_result' => $this->previous(), 'progress' => [
            'requirements.1' => $done('Numerisano'), 'requirements.3' => $done('Katalog'), 'required_documents.0' => $done(''),
        ]])->save();

        $revision = AnalysisRevision::apply($this->previous(), $this->delta(['requirements' => [
            'update' => [['id' => 'U4', 'description' => 'Novi tip', 'reason' => 'Izmjena']],
            'remove' => [['id' => 'U1', 'reason' => 'Uvez se više ne traži']],
        ]]));
        $ai = $this->createMock(TenderAiClient::class);
        $ai->method('analyze')->willReturn(new TenderAiResult($revision['content'] + ['_revision' => array_diff_key($revision, ['content' => 1])], 'claude-sonnet-5-5', 10, 10));
        (new AnalyzeTenderJob($analysis->id))->handle($ai);

        $fresh = $analysis->fresh();
        $this->assertSame('completed', $fresh->status);
        $this->assertArrayNotHasKey('_revision', $fresh->result);
        $this->assertTrue($fresh->progress['requirements.0']['done']);
        $this->assertFalse($fresh->progress['requirements.2']['done']);
        $this->assertStringContainsString('provjeriti ponovo', $fresh->progress['requirements.2']['note']);
        $this->assertSame($user->id, $fresh->progress['requirements.2']['assignee_id']);
        $this->assertTrue($fresh->progress['required_documents.0']['done']);
        $this->assertSame(['Uslov uklonjen: Čvrst uvez', 'Uslov promijenjen: Booster stanice'], array_column($fresh->revisions[0]['changes'], 'title'));
    }

    public function test_execution_requirements_do_not_count_towards_readiness(): void
    {
        $base = ['title' => 'x', 'mandatory' => true];
        $analysis = new TenderAnalysis();
        $analysis->forceFill(['result' => ['requirements' => [
            $base + ['category' => 'technical_specification', 'evidence_stage' => 'not_specified'],
            $base + ['category' => 'technical_specification', 'evidence_stage' => 'with_offer'],
            $base + ['category' => 'formal', 'evidence_stage' => 'not_specified'],
        ]], 'progress' => ['requirements.0' => ['done' => true], 'requirements.2' => ['done' => true]]]);

        $this->assertSame([2, 1], [$analysis->toSummary()['requirements_total'], $analysis->toSummary()['requirements_done']]);
    }

    public function test_instruction_lists_every_existing_item_with_id(): void
    {
        $text = AnalysisRevision::instruction($this->previous(), ['Izmjena 1.pdf']);

        foreach (['"Izmjena 1.pdf"', '"id":"U4"', '"id":"D2"', '"id":"S3"', '"id":"N2"', 'SAMO RAZLIKE', 'Dinamički plan'] as $expected) {
            $this->assertStringContainsString($expected, $text);
        }
        $this->assertStringContainsString('Nema novih dokumenata', AnalysisRevision::instruction($this->previous(), []));
    }
}
