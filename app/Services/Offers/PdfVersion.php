<?php

namespace App\Services\Offers;

use Smalot\PdfParser\Parser;

/**
 * Da li je PDF zaista isti dokument kao Word iz kojeg je napravljen. Poredi se svaki pasus Worda, samo slova i
 * cifre: prelom redova, razmaci, zaglavlja i automatski redni brojevi se između Worda i PDF-a razlikuju.
 */
final class PdfVersion
{
    /** Pasusi prelomljeni preko dvije stranice imaju podnožje u sredini, pa se provjeravaju po dijelovima. */
    private const CHUNK = 24;

    /** Udio teksta koji smije nedostajati (npr. riječ rastavljena na kraju reda); sve što nedostaje se prijavi. */
    private const TOLERANCE = 0.01;

    /** Udio teksta PDF-a kojeg nema u Wordu, a da se i dalje smatra istim dokumentom (automatska numeracija i sl.). */
    private const EXTRA = 0.01;

    /**
     * Sav tekst Worda je u PDF-u. Nijedan dio s brojem ne smije nedostajati: PDF ranije verzije dokumenta, u kojoj
     * je samo jedna količina ili rok drugačiji, nije isti dokument.
     */
    public static function matches(array $result): bool
    {
        return $result['checked'] > 0 && !self::changedNumbers($result) && count($result['missing']) <= $result['checked'] * self::TOLERANCE;
    }

    /** @return list<string> dijelovi teksta s brojem kojih nema u PDF-u */
    public static function changedNumbers(array $result): array
    {
        return array_values(array_filter($result['missing'], fn ($text) => preg_match('/\d/', $text)));
    }

    /**
     * Isti dokument u oba smjera: PDF nema ni znatno više teksta. Word s jednim obrascem je sadržan i u PDF-u cijele
     * tenderske dokumentacije, a taj PDF se ne smije izostaviti iz analize.
     */
    public static function isSameDocument(array $result): bool
    {
        return self::matches($result) && !$result['missing'] && $result['extra'] <= self::EXTRA;
    }

    /** @return array{pages:int, checked:int, missing:list<string>, extra:float} extra = udio teksta PDF-a kojeg nema u Wordu */
    public function compare(string $wordText, string $pdfPath): array
    {
        $pages = (new Parser())->parseFile($pdfPath)->getPages();
        $plain = array_map(fn ($page) => self::plain((string) $page->getText()), $pages);
        $pdf = implode('', $plain);
        $checked = 0;
        $missing = [];
        foreach (preg_split('/[\r\n\t|]+/u', $wordText) ?: [] as $paragraph) {
            foreach (mb_str_split(self::plain($paragraph), self::CHUNK) as $chunk) {
                if (mb_strlen($chunk) < 8) {
                    continue;
                }
                $checked++;
                if (!str_contains($pdf, $chunk) && !self::acrossPages($plain, $chunk)) {
                    $missing[] = $chunk;
                }
            }
        }

        // Količine i rokovi u ćelijama tabele su prekratki za poređenje teksta: svaki broj iz Worda mora biti u PDF-u
        // bar onoliko puta koliko ga ima u Wordu.
        $available = self::numbers(implode("\n", array_map(fn ($page) => (string) $page->getText(), $pages)));
        foreach (self::numbers($wordText) as $number => $count) {
            if ($count > ($available[$number] ?? 0)) {
                $missing[] = (string) $number;
            }
        }

        return ['pages' => count($pages), 'checked' => $checked, 'missing' => $missing, 'extra' => self::extra($pages, self::plain($wordText))];
    }

    /** Udio redova PDF-a kojih nema u Wordu; zaglavlje i podnožje (isti red na više stranica) se ne računaju. */
    private static function extra(array $pages, string $word): float
    {
        $lines = [];
        foreach ($pages as $i => $page) {
            foreach (preg_split('/[\r\n\t]+/u', (string) $page->getText()) ?: [] as $line) {
                $line = self::plain($line);
                if (mb_strlen($line) >= 8) {
                    $lines[$line][$i] = true;
                }
            }
        }
        $total = $extra = 0;
        foreach ($lines as $line => $on) {
            $line = (string) $line;
            // Podnožje nosi i broj stranice, pa se poredi bez završnih cifara.
            $body = preg_replace('/^\d+|\d+$/', '', $line);
            $total += mb_strlen($line);
            // Oznake lista ("a)", "iv.") Word dodaje sam, pa ih u tekstu dokumenta nema.
            $marked = array_filter([1, 2, 3], fn ($n) => mb_strlen($line) - $n >= 8 && str_contains($word, mb_substr($line, $n)));
            if (count($on) >= 3 || $marked || str_contains($word, $line) || str_contains($word, $body)) {
                continue;
            }
            $extra += mb_strlen($line);
        }

        return $total ? round($extra / $total, 4) : 1.0;
    }

    /** @return array<string, int> brojevi iz teksta ("8.396,66" i "8.396.66" su isti) i koliko puta se pojavljuju */
    private static function numbers(string $text): array
    {
        // Datum prelomljen u dva reda ("11.12." / "2026") je isti datum.
        $text = preg_replace('/(\d{1,2}\.)\s*(\d{1,2}\.)\s*(?=(?:19|20)\d\d\b)/', '$1$2', $text) ?? $text;
        preg_match_all('/\d+(?:[.,]\d+)*/', $text, $m);

        return array_count_values(array_map(fn ($n) => str_replace(',', '.', $n), $m[0]));
    }

    /** Pasus prelomljen preko dvije stranice: početak na dnu jedne, ostatak na vrhu sljedeće (između je podnožje). */
    private static function acrossPages(array $pages, string $chunk): bool
    {
        for ($i = 0; $i + 1 < count($pages); $i++) {
            $tail = mb_substr($pages[$i], -500);
            $head = mb_substr($pages[$i + 1], 0, 500);
            for ($cut = 1; $cut < mb_strlen($chunk); $cut++) {
                if (str_contains($tail, mb_substr($chunk, 0, $cut)) && str_contains($head, mb_substr($chunk, $cut)) && max($cut, mb_strlen($chunk) - $cut) >= 8) {
                    return true;
                }
            }
        }

        return false;
    }

    private static function plain(string $text): string
    {
        $text = class_exists(\Normalizer::class) ? (\Normalizer::normalize($text, \Normalizer::FORM_KC) ?: $text) : $text;

        return mb_strtolower(preg_replace('/[^\p{L}\p{N}]+/u', '', $text) ?? '');
    }
}
