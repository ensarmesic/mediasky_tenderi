<?php

namespace App\Services\Offers;

use App\Models\TenderDocument;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use Smalot\PdfParser\Parser;
use Throwable;

/**
 * Prilozi tenderske dokumentacije (obrasci, nacrt ugovora, garancije) kako ih je ugovorni organ dao u PDF-u.
 * Bez AI-a: iz teksta svake stranice se nađe gdje počinje "PRILOG N", a nazivi se uzimaju iz spiska priloga
 * u samoj TD ("Prilog 8: Garancija za ozbiljnost ponude;"). Stranice izdvaja preglednik iz originalnog PDF-a.
 */
final class TdAnnexes
{
    /** Naslov priloga na vrhu stranice: "PRILOG 2.", "Prilog br. 3 - Obrazac za cijenu", "ANEKS 1". */
    private const HEADING = '/^(?:PRILOG|ANEKS)\s*(?:BR\.?\s*|broj\s*)?(\d{1,2})\s*[.:\-–]?\s*(.{0,80})$/iu';

    /** Stavka spiska priloga u TD: "Prilog 4:   Obrazac Izjave iz člana 45. Zakona;". */
    private const LIST_ITEM = '/^(?:PRILOG|ANEKS)\s*(?:BR\.?\s*|broj\s*)?(\d{1,2})\s*[:.\-–]\s*(.{3,120}?)\s*[;.,]?$/iu';

    /** Sam naslov bez naziva ("PRILOG 2.", "Prilog 4"): nije stavka spiska. */
    private const HEADING_ONLY = '/^(?:PRILOG|ANEKS)\s*(?:BR\.?\s*|broj\s*)?\d{1,2}\s*[.:]?$/iu';

    /** Redovi koji nisu naslov (zaglavlje/podnožje stranice). */
    private const PAGE_MARK = '/^(?:strana|stranica|str\.)\s*\d+\s*(?:od|\/)\s*\d+$/iu';

    /**
     * @return array{pages:int, annexes:list<array{number:string,title:string,kind:string,from:int,to:int}>, missing:list<array{number:string,title:string,kind:string}>}|null
     *               null kada dokument nije PDF ili se ne može pročitati
     */
    public function forDocument(TenderDocument $document): ?array
    {
        if (strtolower(pathinfo($document->original_name, PATHINFO_EXTENSION)) !== 'pdf' && $document->mime_type !== 'application/pdf') {
            return null;
        }
        $disk = Storage::disk('local');
        if (!$disk->exists($document->path)) {
            return null;
        }
        $key = 'td-annexes:v2:'.$document->id.':'.$disk->size($document->path).':'.$disk->lastModified($document->path);

        return Cache::remember($key, now()->addDays(30), function () use ($disk, $document) {
            try {
                $pages = array_map(fn ($page) => (string) $page->getText(), (new Parser())->parseFile($disk->path($document->path))->getPages());
            } catch (Throwable) {
                return null;
            }

            return $this->detect($pages);
        });
    }

    /**
     * Tekst dokumentacije za provjere bez AI-a.
     *
     * @return array{text: string, price_forms: string, annexes: list<array>} cijeli tekst, tekst važećih obrazaca
     *               za cijenu (svi lotovi redom) i prilozi bez onih koje je izmjena stavila van snage
     */
    public function read(int $analysisId): array
    {
        $documents = TenderDocument::where('analysis_id', $analysisId)
            ->whereIn('role', [TenderDocument::ROLE_TD, TenderDocument::ROLE_AMENDMENT])
            ->orderByRaw("case when role = 'td' then 0 else 1 end")->orderBy('id')->get();
        $found = self::markReplaced($documents->map(fn ($d) => ['name' => $d->original_name, 'role' => $d->role, 'annexes' => $this->forDocument($d)['annexes'] ?? []])->all());
        $out = ['text' => '', 'price_forms' => '', 'annexes' => []];
        foreach ($documents as $i => $document) {
            if ($this->forDocument($document) === null) {
                continue;
            }
            $pages = array_map(fn ($page) => (string) $page->getText(), (new Parser())->parseFile(Storage::disk('local')->path($document->path))->getPages());
            $out['text'] .= implode("\n", $pages)."\n";
            foreach ($found[$i]['annexes'] as $annex) {
                if (!empty($annex['replaced_by'])) {
                    continue;
                }
                $out['annexes'][] = $annex;
                if (preg_match('/cijen|predmjer|predračun/iu', $annex['title'])) {
                    $out['price_forms'] .= implode("\n", array_slice($pages, $annex['from'] - 1, $annex['to'] - $annex['from'] + 1))."\n";
                }
            }
        }

        return $out;
    }

    /**
     * @param  list<string>  $pages  tekst svake stranice
     */
    public function detect(array $pages): array
    {
        $starts = [];   // broj stranice (1..n) => [broj priloga, red iza naslova, lot]
        $names = [];    // broj priloga => naziv iz spiska u TD
        $pageLines = array_map(self::lines(...), $pages);
        $repeated = self::repeatedLines($pageLines);
        foreach ($pageLines as $index => $lines) {
            $content = array_values(array_filter($lines, fn ($l) => !isset($repeated[$l]) && !preg_match(self::PAGE_MARK, $l) && !preg_match('/^\d{1,3}$/', $l)));

            // Stranica sa spiskom priloga ("Prilog 1: ...; Prilog 2: ...;") nije početak priloga, ni kad je spisak na vrhu.
            $listed = [];
            foreach ($lines as $line) {
                if (preg_match(self::LIST_ITEM, $line, $m) && !preg_match(self::HEADING_ONLY, $line)) {
                    $listed[ltrim($m[1], '0') ?: '0'] = self::spaced(rtrim(trim($m[2]), ' ;.,'));
                }
            }
            if (count($listed) >= 2) {
                $names = $listed + $names;
                continue;
            }

            $heading = null;
            foreach (array_slice($content, 0, 4) as $i => $line) {
                if (preg_match(self::HEADING, $line, $m) && !preg_match('/\b(?:tenderske|dokumentacije|uz|kao|iz)\b/iu', $m[2])) {
                    $rest = trim($m[2], " .:-–\t");
                    $next = $content[$i + 1] ?? '';
                    $lot = preg_match('/\blot\s*-?\s*(\d{1,2})\b/iu', implode("\n", array_slice($content, $i, 7)), $l) ? $l[1] : '';
                    $heading = [ltrim($m[1], '0') ?: '0', self::spaced($rest !== '' ? $rest : (mb_strlen($next) <= 90 ? $next : '')), $lot];
                    break;
                }
            }
            if ($heading) {
                $starts[$index + 1] = $heading;
                continue;
            }
            $names = $listed + $names; // pojedinačno spomenut prilog na običnoj stranici TD
        }

        $annexes = [];
        $pageCount = count($pages);
        $startPages = array_keys($starts);
        foreach ($startPages as $i => $from) {
            [$number, $fallback, $lot] = $starts[$from];
            $to = ($startPages[$i + 1] ?? $pageCount + 1) - 1;
            $last = $annexes ? count($annexes) - 1 : null;
            // Isti prilog ponovljen na sljedećoj stranici ("PRILOG 2 – strana 2 od 2") produžava prethodni.
            // Isti obrazac za drugi lot je zaseban prilog: ponuda se može dati i samo za jedan lot.
            $sameLot = $lot === '' || $lot === ($previousLot ?? '');
            if ($last !== null && $sameLot && $annexes[$last]['number'] === $number && $annexes[$last]['to'] === $from - 1) {
                $annexes[$last]['to'] = $to;
                continue;
            }
            $previousLot = $lot;
            $title = $names[$number] ?? self::titleCase($fallback);
            if ($lot !== '') {
                $title = trim(preg_replace('/\s*\(\s*za svaki lot posebno\s*\)/iu', '', $title) ?? $title).' – Lot '.$lot;
            }
            $annexes[] = ['number' => $number, 'title' => $title, 'kind' => self::kind($title), 'from' => $from, 'to' => $to] + ($lot !== '' ? ['lot' => $lot] : []);
        }

        $found = array_column($annexes, 'number');
        $missing = [];
        foreach ($names as $number => $title) {
            if (!in_array((string) $number, $found, true)) {
                $missing[] = ['number' => (string) $number, 'title' => $title, 'kind' => self::kind($title)];
            }
        }

        return ['pages' => $pageCount, 'annexes' => $annexes, 'missing' => $missing];
    }

    /** @return list<string> neprazni redovi stranice; "(Aneks 3.)" se čita kao "Aneks 3." */
    private static function lines(string $text): array
    {
        $lines = array_map(fn ($l) => trim(preg_replace('/\s+/u', ' ', $l) ?? ''), preg_split('/\R/u', $text) ?: []);
        $lines = array_map(fn ($l) => preg_replace('/^\(\s*((?:PRILOG|ANEKS)[^()]*)\)$/iu', '$1', $l) ?? $l, $lines);

        return array_values(array_filter($lines, fn ($l) => $l !== ''));
    }

    /** Zaglavlje i podnožje: isti red na barem pola stranica. U tekstu PDF-a podnožje često stoji prije naslova. */
    private static function repeatedLines(array $pageLines): array
    {
        $counts = array_count_values(array_merge(...array_map('array_unique', array_values($pageLines)) ?: [[]]));
        $limit = max(3, count($pageLines) / 2);

        // "PRILOG 3" na vrhu svake stranice obrasca je naslov priloga, a ne zaglavlje dokumenta.
        return array_filter($counts, fn ($count, $line) => $count >= $limit && !preg_match(self::HEADING, (string) $line), ARRAY_FILTER_USE_BOTH);
    }

    /** Riječi iz naziva priloga, za PDF-ove iz kojih se tekst čita bez razmaka ("Obrazaczacijenuponude"). */
    private const TITLE_WORDS = ['obrazac', 'obrasca', 'obrasci', 'za', 'dostavljanje', 'dostavu', 'ponude', 'ponudu', 'ponuda', 'ponuđača', 'cijenu', 'cijene',
        'svaki', 'lot', 'posebno', 'povjerljivih', 'povjerljivim', 'informacija', 'informacijama', 'izjave', 'izjava', 'izjavu', 'o', 'ispunjenosti', 'uslova', 'iz', 'člana', 'stav',
        'zjn', 'bih', 'zakona', 'javnim', 'nabavkama', 'garancije', 'garancija', 'dobro', 'uredno', 'izvršenje', 'ugovora', 'ugovor', 'nacrt', 'urnek', 'model', 'sadržaj',
        'obavještenje', 'obavještenja', 'nabavci', 'sažetak', 'ozbiljnost', 'obezbjeđenje', 'u', 'garantnom', 'periodu', 'tehnička', 'specifikacija', 'spisak', 'popis',
        'dokumenata', 'predmjer', 'predračun', 'radova', 'roba', 'usluga', 'i', 'sa', 'podugovaranju', 'ovlaštenje', 'punomoć', 'referenci', 'tabela'];

    /** Vraća razmake u naziv bez razmaka. Ako se neki dio ne prepozna, ostaje kako piše. */
    private static function spaced(string $title): string
    {
        if (str_contains($title, ' ') || mb_strlen($title) < 12) {
            return $title;
        }
        $title = preg_replace_callback('/\p{L}+/u', function ($m) {
            // $best[n] = najduže riječi koje tačno pokrivaju prvih n slova.
            $text = $m[0];
            $best = [0 => []];
            for ($end = 1, $length = mb_strlen($text); $end <= $length; $end++) {
                foreach (self::TITLE_WORDS as $word) {
                    $start = $end - mb_strlen($word);
                    if ($start >= 0 && isset($best[$start]) && mb_strtolower(mb_substr($text, $start, $end - $start)) === $word
                        && (!isset($best[$end]) || count($best[$start]) + 1 < count($best[$end]))) {
                        $best[$end] = [...$best[$start], mb_substr($text, $start, $end - $start)];
                    }
                }
            }

            return implode(' ', $best[mb_strlen($text)] ?? [$text]);
        }, $title) ?? $title;

        return trim(preg_replace(['/(?<=\p{L})(?=\d)/u', '/(?<=\d\.)(?=\p{L})/u', '/(?<=\p{L})(?=\()/u', '/\s*–\s*/u'], [' ', ' ', ' ', ' – '], $title) ?? $title);
    }

    /**
     * Prilog koji je izmjena TD objavila ponovo zamjenjuje raniji s istim brojem (i lotom): stari obrazac je van
     * snage i ponuda na njemu se odbacuje. Ranijem se upisuje "replaced_by" s nazivom dokumenta izmjene.
     *
     * @param  list<array>  $documents  dokumenti redom kako su objavljeni, s ključevima name, role i annexes
     */
    public static function markReplaced(array $documents): array
    {
        foreach ($documents as $later => $document) {
            if ($document['role'] !== TenderDocument::ROLE_AMENDMENT) {
                continue;
            }
            foreach ($document['annexes'] as $new) {
                for ($i = 0; $i < $later; $i++) {
                    foreach ($documents[$i]['annexes'] as $k => $old) {
                        $sameLot = !isset($new['lot']) || ($old['lot'] ?? '') === $new['lot'];
                        if ($old['number'] === $new['number'] && $sameLot) {
                            $documents[$i]['annexes'][$k]['replaced_by'] = $document['name'];
                        }
                    }
                }
            }
        }

        return $documents;
    }

    /** form = popunjava se i prilaže; contract = nacrt ugovora; bank = izdaje banka; info = informativno. */
    public static function kind(string $title): string
    {
        $t = mb_strtolower($title);

        return match (true) {
            str_contains($t, 'garancij') || str_contains($t, 'banke') => 'bank',
            str_contains($t, 'ugovor') && (str_contains($t, 'nacrt') || str_contains($t, 'model') || str_starts_with($t, 'ugovor')) => 'contract',
            str_contains($t, 'obavještenj') || str_contains($t, 'obavjestenj') || str_contains($t, 'tehnička specifikacija') || str_contains($t, 'projekt') => 'info',
            default => 'form',
        };
    }

    /** "OBRAZAC ZA  PONUDU" -> "Obrazac za ponudu" (naslov iz same stranice kada TD nema spisak priloga). */
    private static function titleCase(string $text): string
    {
        $text = trim(preg_replace('/\s+/u', ' ', $text) ?? '');
        if ($text === '' || mb_strtoupper($text) !== $text) {
            return $text;
        }

        return mb_strtoupper(mb_substr($text, 0, 1)).mb_strtolower(mb_substr($text, 1));
    }
}
