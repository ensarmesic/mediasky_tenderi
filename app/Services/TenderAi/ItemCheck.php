<?php

namespace App\Services\TenderAi;

/**
 * Provjera predmjera bez AI-a: količine koje je Claude izdvojio porede se, redom, s parovima
 * "jedinica mjere + količina" iz teksta samog obrasca za cijenu u PDF-u. Tako se vidi da li je neka stavka
 * preskočena, dodana ili joj je količina pogrešno prepisana. Nalaz ide u napomene o dokumentaciji.
 */
final class ItemCheck
{
    private const PREFIX = 'Automatska provjera predmjera: ';

    private const ITEM_NOTE = 'Količinu provjeriti prema PDF-u.';

    /** Jedinica mjere iza koje slijedi broj; "Obračun po m 3" (m³) je opis, a ne količina. */
    private const ROW = "/(?<!\\bpo )(?<![\\p{L}\\d])(pauš\\p{L}*\\.?|kom\\.?|kompl\\p{L}*\\.?|kpl\\.?|set|par|m\\s?[123²³]|m['’]?|kg|t|lit|l|h|sat[ia]?|dan[a]?)\\s+(\\d[\\d.,]*)(?![\\d%])/iu";

    /** Ispod ovog udjela poklapanja tekst PDF-a nije pouzdan za poređenje (skeniran, drugačiji raspored kolona). */
    private const MIN_MATCH = 0.8;

    private const MAX_LISTED = 12;

    /** Dodaje nalaz u napomene analize; bez pouzdanog teksta obrasca vraća analizu bez izmjene. */
    public static function annotate(array $result, string $formText): array
    {
        $result['notes'] = array_values(array_filter($result['notes'], fn ($note) => !str_starts_with($note, self::PREFIX)));
        foreach ($result['items'] as &$item) {
            $item['note'] = trim(str_replace(self::ITEM_NOTE, '', $item['note']));
        }
        unset($item);

        $check = self::compare($result['items'], $formText);
        if (!$check) {
            return $result;
        }
        $problems = [];
        foreach ($check['items'] as $index) {
            $item = &$result['items'][$index];
            $problems[] = trim($item['item_code'].' '.mb_substr($item['description'], 0, 60)).' ('.trim($item['quantity'].' '.$item['unit']).') nije nađena s tom količinom';
            $item['note'] = trim($item['note'].' '.self::ITEM_NOTE);
            unset($item);
        }
        foreach ($check['rows'] as $row) {
            $problems[] = "u PDF-u postoji red \"…{$row['context']}\" koji nije u stavkama";
        }
        $total = count($result['items']);
        if (!$problems) {
            array_unshift($result['notes'], self::PREFIX."svih {$total} količina slaže se s obrascem za cijenu u PDF-u.");

            return $result;
        }
        $more = count($problems) - self::MAX_LISTED;
        array_unshift($result['notes'], self::PREFIX.'PROVJERITI prije unosa cijena. Slaže se '.($total - count($check['items']))." od {$total} stavki. "
            .implode('; ', array_slice($problems, 0, self::MAX_LISTED)).($more > 0 ? "; i još {$more}" : '').'.');

        return $result;
    }

    /**
     * @return array{items: list<int>, rows: list<array{quantity: float, context: string}>}|null
     *               indeksi stavki i redovi PDF-a bez para; null kada se ne može pouzdano porediti
     */
    public static function compare(array $items, string $formText): ?array
    {
        $rows = self::rows($formText);
        $wanted = array_map(fn ($item) => is_numeric($item['quantity']) ? round((float) $item['quantity'], 3) : null, $items);
        $n = count($wanted);
        $m = count($rows);
        if ($n < 3 || $m < 3 || $n > 3000 || $m > 3000) {
            return null;
        }

        // Najduži zajednički niz količina: redoslijed u analizi i u obrascu je isti.
        $same = fn (int $i, int $j) => $wanted[$i] !== null && abs($wanted[$i] - $rows[$j]['quantity']) < 0.0011;
        $length = array_fill(0, $n + 1, array_fill(0, $m + 1, 0));
        for ($i = $n - 1; $i >= 0; $i--) {
            for ($j = $m - 1; $j >= 0; $j--) {
                $length[$i][$j] = $same($i, $j) ? $length[$i + 1][$j + 1] + 1 : max($length[$i + 1][$j], $length[$i][$j + 1]);
            }
        }
        if ($length[0][0] < self::MIN_MATCH * max($n, $m)) {
            return null;
        }
        $unmatchedItems = $unmatchedRows = [];
        for ($i = $j = 0; $i < $n || $j < $m;) {
            if ($i < $n && $j < $m && $same($i, $j)) {
                $i++;
                $j++;
            } elseif ($j >= $m || ($i < $n && $length[$i + 1][$j] >= $length[$i][$j + 1])) {
                $unmatchedItems[] = $i++;
            } else {
                $unmatchedRows[] = $rows[$j++];
            }
        }

        return ['items' => $unmatchedItems, 'rows' => $unmatchedRows];
    }

    /** @return list<array{quantity: float, context: string}> */
    private static function rows(string $text): array
    {
        $text = preg_replace('/\s+/u', ' ', $text) ?? '';
        preg_match_all(self::ROW, $text, $matches, PREG_SET_ORDER | PREG_OFFSET_CAPTURE);
        $rows = [];
        foreach ($matches as $match) {
            $quantity = TenderAnalysisSchema::parseQuantity(rtrim($match[2][0], '.,'));
            if ($quantity === null) {
                continue;
            }
            $before = mb_substr(mb_strcut($text, 0, $match[0][1]), -45);
            $rows[] = ['quantity' => round((float) $quantity, 3), 'context' => trim($before).' '.$match[0][0]];
        }

        return $rows;
    }
}
