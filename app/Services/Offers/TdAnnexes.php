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
        $key = 'td-annexes:v1:'.$document->id.':'.$disk->size($document->path).':'.$disk->lastModified($document->path);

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
     * @param  list<string>  $pages  tekst svake stranice
     */
    public function detect(array $pages): array
    {
        $starts = [];   // broj stranice (1..n) => [broj priloga, red iza naslova]
        $names = [];    // broj priloga => naziv iz spiska u TD
        foreach ($pages as $index => $text) {
            $lines = array_values(array_filter(array_map(fn ($l) => trim(preg_replace('/\s+/u', ' ', $l) ?? ''), preg_split('/\R/u', $text) ?: []), fn ($l) => $l !== ''));
            $content = array_values(array_filter($lines, fn ($l) => !preg_match(self::PAGE_MARK, $l)));

            // Stranica sa spiskom priloga ("Prilog 1: ...; Prilog 2: ...;") nije početak priloga, ni kad je spisak na vrhu.
            $listed = [];
            foreach ($lines as $line) {
                if (preg_match(self::LIST_ITEM, $line, $m) && !preg_match(self::HEADING_ONLY, $line)) {
                    $listed[ltrim($m[1], '0') ?: '0'] = rtrim(trim($m[2]), ' ;.,');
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
                    $heading = [ltrim($m[1], '0') ?: '0', $rest !== '' ? $rest : (mb_strlen($next) <= 90 ? $next : '')];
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
            [$number, $fallback] = $starts[$from];
            $to = ($startPages[$i + 1] ?? $pageCount + 1) - 1;
            $last = $annexes ? count($annexes) - 1 : null;
            // Isti prilog ponovljen na sljedećoj stranici ("PRILOG 2 – strana 2 od 2") produžava prethodni.
            if ($last !== null && $annexes[$last]['number'] === $number && $annexes[$last]['to'] === $from - 1) {
                $annexes[$last]['to'] = $to;
                continue;
            }
            $title = $names[$number] ?? self::titleCase($fallback);
            $annexes[] = ['number' => $number, 'title' => $title, 'kind' => self::kind($title), 'from' => $from, 'to' => $to];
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
