<?php

namespace Tests\Feature;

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
}
