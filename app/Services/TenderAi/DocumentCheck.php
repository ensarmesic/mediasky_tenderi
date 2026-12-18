<?php

namespace App\Services\TenderAi;

/**
 * Provjera analize prema tekstu dokumentacije, bez AI-a: da li rok za ponude zaista piše u dokumentaciji,
 * da li se vrijednosti lotova slažu s ukupnom i da li je svaki obrazac iz TD naveden u analizi.
 * Nalazi idu u napomene o dokumentaciji; kad se ne može pouzdano provjeriti, ne piše se ništa.
 */
final class DocumentCheck
{
    private const PREFIX = 'Automatska provjera analize: ';

    /**
     * @param  string  $text  tekst svih PDF dokumenata
     * @param  list<array{number:string,title:string,kind:string}>  $annexes  važeći prilozi nađeni u dokumentaciji
     */
    public static function annotate(array $result, string $text, array $annexes): array
    {
        $result['notes'] = array_values(array_filter($result['notes'], fn ($note) => !str_starts_with($note, self::PREFIX)));
        $problems = [...self::deadline($result, $text), ...self::lots($result), ...self::annexes($result, $annexes)];
        if ($problems) {
            array_unshift($result['notes'], self::PREFIX.'PROVJERITI. '.implode(' ', $problems));
        }

        return $result;
    }

    private static function deadline(array $result, string $text): array
    {
        $date = TenderAnalysisSchema::submissionDeadline($result);
        $compact = preg_replace('/\s+/u', '', $text) ?? '';
        // Skeniran dokument nema tekst za poređenje.
        if (mb_strlen($compact) < 2000) {
            return [];
        }
        if ($date === null) {
            return ['Rok za predaju ponuda nije pronađen: upišite ga prema TD.'];
        }
        [$year, $month, $day] = explode('-', $date);
        $pattern = '~(?<!\d)0?'.(int) $day.'[./-]0?'.(int) $month.'[./-]'.$year.'~';

        return preg_match($pattern, $compact) || str_contains($compact, $date)
            ? [] : ["Rok za ponude {$day}.{$month}.{$year}. ne piše u tekstu dokumentacije."];
    }

    private static function lots(array $result): array
    {
        $values = array_map(fn ($lot) => self::amount($lot['estimated_value']), $result['overview']['lots']);
        $total = self::amount($result['overview']['estimated_value']);
        if (count($values) < 2 || $total === null || in_array(null, $values, true)) {
            return [];
        }
        $sum = array_sum($values);

        return abs($sum - $total) <= 1
            ? [] : ['Zbir vrijednosti lotova ('.number_format($sum, 2, ',', '.').' KM) ne odgovara ukupnoj procijenjenoj vrijednosti ('.number_format($total, 2, ',', '.').' KM).'];
    }

    private static function annexes(array $result, array $annexes): array
    {
        $mentioned = mb_strtolower(json_encode([$result['required_documents'], $result['requirements'], $result['guarantees']], JSON_UNESCAPED_UNICODE));
        $missing = [];
        foreach ($annexes as $annex) {
            $number = preg_quote($annex['number'], '~');
            if ($annex['kind'] !== 'info' && !preg_match("~(?:prilo[gz]\\p{L}*|aneks\\p{L}*)\\s*(?:br\\.?|broj)?\\s*{$number}(?!\\d)~u", $mentioned)) {
                $missing[$annex['number']] = "Prilog {$annex['number']} ({$annex['title']})";
            }
        }

        return $missing ? ['Nije spomenuto u uslovima ni dokumentima: '.implode(', ', $missing).'.'] : [];
    }

    /** Prvi novčani iznos u tekstu: "390.194,00 KM bez PDV-a" -> 390194.0 */
    private static function amount(string $value): ?float
    {
        if (!preg_match('/\d[\d.,]*\d/', $value, $m)) {
            return null;
        }
        $number = TenderAnalysisSchema::parseQuantity($m[0]);
        // "60.000" je šezdeset hiljada, a ne šezdeset.
        if (preg_match('/^\d{1,3}(?:\.\d{3})+$/', $m[0])) {
            $number = str_replace('.', '', $m[0]);
        }

        return $number === null ? null : (float) $number;
    }
}
