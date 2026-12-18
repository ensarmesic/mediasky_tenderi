<?php

namespace Tests\Feature;

use App\Services\TenderAi\TenderAnalysisSchema;
use Tests\TestCase;

class TenderAnalysisSchemaTest extends TestCase
{
    /** Formati količina iz stvarnih obrazaca za cijenu (Lukavac, Živinice). */
    public function test_quantities_from_real_price_forms_are_parsed(): void
    {
        $cases = [
            '8.396.66' => '8396.66',
            '5.622.29' => '5622.29',
            '1.000.00' => '1000.00',
            '5.622,29' => '5622.29',
            '99,0' => '99.0',
            '1,84' => '1.84',
            '0,92' => '0.92',
            '125,80' => '125.80',
            '105.00' => '105.00',
            '12500' => '12500',
            '2' => '2',
        ];
        foreach ($cases as $input => $expected) {
            $this->assertSame($expected, TenderAnalysisSchema::parseQuantity($input), "Količina {$input}");
        }
        $this->assertNull(TenderAnalysisSchema::parseQuantity('Pauš.'));
        $this->assertNull(TenderAnalysisSchema::parseQuantity(''));
    }

    public function test_normalize_cleans_item_quantities_and_new_fields(): void
    {
        $result = TenderAnalysisSchema::normalize([
            'items' => [['description' => 'Iskolčenje trase', 'unit' => 'm1', 'quantity' => '8.396.66']],
            'requirements' => [['title' => 'Uvjerenje suda', 'evidence_stage' => 'kasnije']],
            'required_documents' => [['name' => 'Izjava čl. 45', 'stage' => 'with_offer']],
            'amendments' => [['document' => 'Izmjena TD', 'date_iso' => '2026-12-04', 'change' => 'Novi rok 15.12.2026.']],
        ]);

        $this->assertSame('8396.66', $result['items'][0]['quantity']);
        $this->assertSame('not_specified', $result['requirements'][0]['evidence_stage']);
        $this->assertSame('', $result['requirements'][0]['legal_basis']);
        $this->assertSame('with_offer', $result['required_documents'][0]['stage']);
        $this->assertSame('Novi rok 15.12.2026.', $result['amendments'][0]['change']);
        $this->assertSame([], $result['risks']);
    }

    public function test_system_prompt_contains_verified_law_reference(): void
    {
        $prompt = TenderAnalysisSchema::systemPrompt();

        $this->assertStringContainsString('<zakon>', $prompt);
        $this->assertStringContainsString('39/14, 59/22 i 50/24', $prompt);
        $this->assertStringContainsString('1,5% procijenjene vrijednosti', $prompt);
        $this->assertStringContainsString('750 KM', $prompt);
        $this->assertStringContainsString('Izmjene i ispravke TD imaju prednost', $prompt);
        $this->assertStringContainsString('evidence_stage', TenderAnalysisSchema::analysisInstruction(2));
        $instruction = TenderAnalysisSchema::analysisInstruction(2);
        $this->assertStringContainsString('Današnji datum je '.now()->format('d.m.Y.'), $instruction);
        foreach (['Provjera količina', 'unutrašnje umjesto vanjskih mjera', 'najraniji dozvoljeni datum', 'tačno kako piše u obrascu i rekapitulaciji', 'napomenama ispod obrazaca'] as $rule) {
            $this->assertStringContainsString($rule, $instruction);
        }
    }

    public function test_schema_stays_strict_for_structured_outputs(): void
    {
        $check = function (array $schema) use (&$check) {
            if ($schema['type'] === 'object') {
                $this->assertFalse($schema['additionalProperties']);
                $this->assertSame(array_keys($schema['properties']), $schema['required']);
                array_map($check, $schema['properties']);
            } elseif ($schema['type'] === 'array') {
                $check($schema['items']);
            }
        };
        $check(TenderAnalysisSchema::jsonSchema());
    }
}
