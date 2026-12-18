<?php

namespace Tests\Feature;

use App\Services\TenderAi\DocumentCheck;
use App\Services\TenderAi\ItemCheck;
use App\Services\TenderAi\TenderAnalysisSchema;
use Tests\TestCase;

/** Provjera predmjera prema tekstu obrasca iz PDF-a, bez AI-a. */
class ItemCheckTest extends TestCase
{
    private const FORM = "POZ OPIS JEDINICA KOLICINA I PRIPREMNI 1. Priprema gradilišta Obračun paušalno. Pauš. 1 2. Iskolčenje trase m1 8.396.66 "
        ."*tucanik m3 105.00 *asfalt m2 254.00 4. Beton debljine 20 cm. Obračun po m 3 m 3 99,0 5. Oluk m' 10,60 6. Vrata dim. 80x200 cm kom 2 UKUPNA CIJENA";

    private function analysis(array $quantities, array $notes = []): array
    {
        return TenderAnalysisSchema::normalize([
            'items' => array_map(fn ($q) => ['item_code' => 'x', 'description' => "Stavka {$q}", 'unit' => 'm', 'quantity' => $q], $quantities),
            'notes' => $notes,
        ]);
    }

    public function test_confirms_when_every_quantity_matches(): void
    {
        $old = 'Automatska provjera predmjera: stari nalaz';
        $out = ItemCheck::annotate($this->analysis(['1', '8396.66', '105', '254', '99', '10.6', '2'], [$old, 'Druga']), self::FORM);

        $this->assertSame(['Automatska provjera predmjera: svih 7 količina slaže se s obrascem za cijenu u PDF-u.', 'Druga'], $out['notes']);
    }

    public function test_reports_skipped_row_and_wrong_quantity(): void
    {
        $skipped = ItemCheck::annotate($this->analysis(['1', '8396.66', '105', '99', '10.6', '2']), self::FORM);
        $this->assertStringContainsString('asfalt m2 254.00', $skipped['notes'][0]);
        $this->assertStringContainsString('Slaže se 6 od 6', $skipped['notes'][0]);

        $wrong = ItemCheck::annotate($this->analysis(['1', '8396.66', '105', '254', '9.9', '10.6', '2']), self::FORM);
        $this->assertStringContainsString('Stavka 9.9', $wrong['notes'][0]);
        $this->assertStringContainsString('provjeriti', $wrong['items'][4]['note']);
        $this->assertSame('', $wrong['items'][3]['note']);
    }

    public function test_stays_silent_when_text_is_not_comparable(): void
    {
        $result = $this->analysis(['1', '2', '3', '4', '5']);

        $this->assertSame([], ItemCheck::annotate($result, '')['notes']);
        $this->assertSame([], ItemCheck::annotate($result, self::FORM)['notes']);
    }

    public function test_document_check_finds_wrong_deadline_lots_and_missing_annex(): void
    {
        $text = str_repeat('Tekst tenderske dokumentacije. ', 100).'Krajnji rok je 19. 10. 2026. godine';
        $annexes = [['number' => '1', 'title' => 'Obavještenje', 'kind' => 'info'], ['number' => '5', 'title' => 'Izjava', 'kind' => 'form'], ['number' => '10', 'title' => 'Sadržaj ponude', 'kind' => 'form']];
        $analysis = fn (string $date, string $lot2, string $document) => TenderAnalysisSchema::normalize([
            'overview' => ['estimated_value' => '60.000 KM', 'lots' => [['estimated_value' => '20.000,00 KM'], ['estimated_value' => $lot2]]],
            'deadlines' => [['kind' => 'submission', 'date_iso' => $date]],
            'required_documents' => [['name' => 'Izjava (Aneks 5)'], ['name' => $document]],
        ]);

        $this->assertSame([], DocumentCheck::annotate($analysis('2026-10-19', '40.000,00 KM', 'Sadržaj (Prilog br. 10)'), $text, $annexes)['notes']);

        $note = DocumentCheck::annotate($analysis('2026-10-09', '30.000,00 KM', 'Sadržaj'), $text, $annexes)['notes'][0];
        $this->assertStringContainsString('09.10.2026. ne piše', $note);
        $this->assertStringContainsString('50.000,00 KM', $note);
        $this->assertStringContainsString('Prilog 10 (Sadržaj ponude)', $note);
        $this->assertStringNotContainsString('Prilog 5', $note);

        // Skeniran dokument bez teksta: bez lažnog nalaza o roku.
        $this->assertSame([], DocumentCheck::annotate($analysis('2026-10-09', '40.000,00 KM', 'Aneks 10'), '', [])['notes']);
    }
}
