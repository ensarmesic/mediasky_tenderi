<?php

namespace App\Services;

use DOMDocument;
use DOMXPath;
use RuntimeException;
use ZipArchive;

class TenderImportService
{
    public function pdfNumber(mixed $value): string
    {
        $raw = str_replace(' ', '', trim((string) $value));
        if ($raw === '') {
            return '';
        }if (str_contains($raw, ',')) {
            return str_replace(',', '.', str_replace('.', '', $raw));
        }$p = explode('.', $raw);

        return count($p) > 2 && strlen(end($p)) === 2 ? implode('', array_slice($p, 0, -1)).'.'.end($p) : $raw;
    }

    public function parseTenderPdfText(string $text): array
    {
        $terminal = '/^(.*?)(?:\s+)(Pauš\.?|pauš\.?|m1|m2|m3|kom)\s+([\d.,]+)\s*$/iu';
        $categoryPattern = '/^([IVXLCDM]+)\s+(.+?RADOVI)\s*$/iu';
        $itemPattern = '/^([1-9]\d?)\.\s+(.*)$/u';
        $ignored = '/^(?:Strana\s+\d+\s+od\s+\d+|POZ\s+OPIS\s+RADOVA|PRILOG\s+\d+|OBRAZAC\s+ZA\s+CIJENU|Broj\s+nabavke|Naziv\s+dobavljača|Ponuda\s+br\.|ZBIRNA\s+REKAPITULACIJA|JEDINICA|MJERE|KOLIČINA|KOLICINA|JEDINIČNA|JEDINICNA|UKUPNA|CIJENA|\(KM\))$/iu';
        $rows = [];
        $category = 'Uvezene stavke';
        $itemCode = '';
        $main = [];
        $childIndex = 0;
        $subsection = '';
        $explicit = false;
        $children = [];
        $clean = fn ($a) => trim(preg_replace('/\s+/u', ' ', implode(' ', array_filter(array_map(fn ($x) => trim((string) $x), $a), fn ($x) => $x !== ''))));
        $source = preg_split('/\R/u', $text) ?: [];
        $normalized = [];
        for ($si = 0; $si < count($source); $si++) {
            $current = trim($source[$si]);
            $next = [];
            for ($sj = $si + 1; $sj < count($source) && count($next) < 3; $sj++) {
                if (trim($source[$sj]) !== '') {
                    $next[] = [$sj, trim($source[$sj])];
                }
            }if (preg_match('/po m$/iu', $current) && isset($next[1]) && preg_match('/^[123]$/', $next[0][1]) && $next[1][1] === '.') {
                $normalized[] = $current.$next[0][1].'.';
                $si = $next[1][0];
            } elseif (preg_match('/(?:^|\s)m$/u', $current) && isset($next[1]) && preg_match('/^[123]$/', $next[0][1]) && preg_match('/^[\d.,]+$/', $next[1][1])) {
                $normalized[] = $current.$next[0][1].' '.$next[1][1];
                $si = $next[1][0];
            } else {
                $normalized[] = $source[$si];
            }
        }
        foreach ($normalized as $raw) {
            $line = trim(preg_replace('/\s+/u', ' ', $raw));
            if ($line === '' || preg_match($ignored, $line)) {
                continue;
            }$upper = mb_strtoupper($line, 'UTF-8');
            if (str_contains($upper, 'JEDINICA MJERE') && str_contains($upper, 'KOLIČINA')) {
                continue;
            }if (str_starts_with($upper, 'UKUPNA CIJENA') || str_starts_with($upper, 'UKUPNO CIJENA')) {
                continue;
            }
            if (preg_match($categoryPattern, $line, $m) && ! str_starts_with($upper, 'UKUPNA')) {
                $category = mb_convert_case(trim($m[2]), MB_CASE_TITLE, 'UTF-8');
                $itemCode = '';
                $main = [];
                $children = [];
                $childIndex = 0;
                $subsection = '';
                $explicit = false;

                continue;
            }
            if (preg_match($itemPattern, $line, $m)) {
                $itemCode = $m[1];
                $main = $m[2] !== '' ? [$m[2]] : [];
                $children = [];
                $childIndex = 0;
                $subsection = '';
                $explicit = false;
                if ($m[2] !== '' && preg_match($terminal, $m[2], $inline)) {
                    $rows[] = $this->row($category, $itemCode, $this->normalizePdfDescription(trim($inline[1])), '', rtrim(trim($inline[2]), '.'), $this->pdfNumber($inline[3]));
                    $itemCode = '';
                    $main = [];
                }

continue;
            }if ($itemCode === '') {
                continue;
            }
            if (str_starts_with($line, '*')) {
                $explicit = true;
                $children = [ltrim($line, "* \t")];
            } elseif (preg_match('/^[A-ZČĆŽŠĐ ]{4,40}$/u', $line) && ! preg_match($terminal, $line)) {
                $subsection = mb_convert_case($line, MB_CASE_TITLE, 'UTF-8');
                $explicit = true;
                $children = [];

                continue;
            } elseif ($explicit) {
                $children[] = $line;
            } else {
                $main[] = $line;
            }
            $combined = $clean($explicit ? $children : $main);
            if (! preg_match($terminal, $combined, $m)) {
                continue;
            }$description = trim($m[1]);
            $unit = rtrim(trim($m[2]), '.');
            $qty = $this->pdfNumber($m[3]);
            $variant = $explicit;
            $variantTail = 1;
            if (! $variant && count($main) > 1) {
                $last = end($main);
                $previous = mb_strtolower(rtrim($clean(array_slice($main, 0, -1))), 'UTF-8');
                if (preg_match($terminal, $last, $lm) && (str_ends_with($previous, 'obračun po m3.') || str_ends_with($previous, 'obračun po m3'))) {
                    $variant = true;
                    $description = trim($lm[1]);
                } elseif (count($main) > 2) {
                    $tail = $clean(array_slice($main, -2));
                    $previous = mb_strtolower(rtrim($clean(array_slice($main, 0, -2))), 'UTF-8');
                    if (preg_match($terminal, $tail, $lm) && (str_ends_with($previous, 'obračun po m3.') || str_ends_with($previous, 'obračun po m3'))) {
                        $variant = true;
                        $variantTail = 2;
                        $description = trim($lm[1]);
                    }
                }
            }
            $secondary = '';
            if ($variant) {
                $childIndex++;
                $rowCode = $itemCode.'.'.$childIndex;
                $description = ($subsection !== '' ? $subsection.': ' : '').$description;
                $shared = $clean($main);
                if ($shared !== '') {
                    $secondary = $description;
                    $description = $shared;
                }if (! $explicit) {
                    for ($drop = 0; $drop < $variantTail && $main; $drop++) {
                        array_pop($main);
                    }
                }$children = [];
                $explicit = false;
            } else {
                $rowCode = $itemCode;
                $main = [];
            }if ($description !== '') {
                $rows[] = $this->row($category, $rowCode, $this->normalizePdfDescription($description), $this->normalizePdfDescription($secondary), $unit, $qty);
            }
        }

return $rows;
    }

    public function parseXlsxBytes(string $bytes, string $fileName = 'import.xlsx'): array
    {
        $tmp = tempnam(sys_get_temp_dir(), 'tender_xlsx_');
        if ($tmp === false || file_put_contents($tmp, $bytes) === false) {
            throw new RuntimeException('invalid_xlsx');
        }$z = new ZipArchive;
        try {
            if ($z->open($tmp) !== true) {
                throw new RuntimeException('invalid_xlsx');
            }$names = [];
            for ($i = 0; $i < $z->numFiles; $i++) {
                $names[] = $z->getNameIndex($i);
            }$shared = [];
            if (in_array('xl/sharedStrings.xml', $names, true)) {
                $doc = $this->xml($z->getFromName('xl/sharedStrings.xml'));
                $xp = new DOMXPath($doc);
                foreach ($xp->query('//*[local-name()="si"]') as $item) {
                    $v = '';
                    foreach ($xp->query('.//*[local-name()="t"]', $item) as $n) {
                        $v .= $n->textContent;
                    }$shared[] = $v;
                }
            }$sheets = array_values(array_filter($names, fn ($n) => preg_match('#^xl/worksheets/sheet\d+\.xml$#i', $n)));
            sort($sheets, SORT_NATURAL | SORT_FLAG_CASE);
            if (! $sheets) {
                throw new RuntimeException('xlsx_no_sheet');
            }$doc = $this->xml($z->getFromName($sheets[0]));
            $xp = new DOMXPath($doc);
            $grid = [];
            foreach ($xp->query('//*[local-name()="sheetData"]/*[local-name()="row"]') as $re) {
                $cells = [];
                foreach ($xp->query('./*[local-name()="c"]', $re) as $c) {
                    $col = $this->columnIndex($c->getAttribute('r') ?: 'A1');
                    $type = $c->getAttribute('t');
                    $vn = $xp->query('./*[local-name()="v"]', $c)->item(0);
                    $inline = '';
                    foreach ($xp->query('.//*[local-name()="t"]', $c) as $n) {
                        $inline .= $n->textContent;
                    }$raw = $vn ? $vn->textContent : $inline;
                    $value = $type === 's' && ctype_digit($raw) && isset($shared[(int) $raw]) ? $shared[(int) $raw] : $raw;
                    while (count($cells) <= $col) {
                        $cells[] = '';
                    }$cells[$col] = trim((string) $value);
                }$grid[] = $cells;
            }$rows = $this->worksheetRows($grid);
            if (! $rows) {
                throw new RuntimeException('xlsx_no_rows');
            }

return ['fileName' => $fileName ?: 'import.xlsx', 'rows' => $rows, 'altLabels' => null];
        } finally {
            if ($z->status === ZipArchive::ER_OK) {
                $z->close();
            }@unlink($tmp);
        }
    }

    public function worksheetRows(array $grid): array
    {
        $hi = -1;
        $headers = [];
        foreach ($grid as $i => $cells) {
            $n = array_map(fn ($v) => $this->normalizeHeader($v), $cells);
            if (in_array('opis', $n, true)) {
                $hi = $i;
                $headers = $n;
                break;
            }
        }if ($hi < 0) {
            throw new RuntimeException('xlsx_header_missing');
        }$find = function ($aliases) use ($headers) {
            foreach ($headers as $i => $h) {
                foreach ($aliases as $a) {
                    if ($h === $a || str_contains($h, $a)) {
                        return $i;
                    }
                }
            }

return -1;
        };
        $cols = ['category' => $find(['kategorija', 'category', 'grupa']), 'itemCode' => $find(['r br', 'redni broj', 'sifra', 'broj stavke']), 'description' => $find(['opis', 'naziv stavke']), 'description2' => $find(['opis 2', 'dodatni opis']), 'unit' => $find(['jedinica mjere', 'jm', 'jedinica']), 'qty' => $find(['kolicina', 'quantity']), 'price' => $find(['jedinicna cijena', 'cijena', 'price'])];
        $rows = [];
        $cat = 'Uvezene stavke';
        foreach (array_slice($grid, $hi + 1) as $cells) {
            $get = fn ($k) => trim((string) (($cols[$k] >= 0 && $cols[$k] < count($cells)) ? $cells[$cols[$k]] : ''));
            $pop = array_values(array_filter(array_map(fn ($v) => trim((string) $v), $cells), fn ($v) => $v !== ''));
            $first = trim((string) ($cells[0] ?? ''));
            if ($cols['category'] < 0 && count($pop) === 1 && (preg_match('/^[IVXLCDM]+\s*-\s*.+/i', $first) || ! preg_match('/^\d+(?:\.\d+)*$/', $first))) {
                $cat = trim(preg_replace('/^[IVXLCDM]+\s*-\s*/i', '', $first)) ?: $cat;

                continue;
            }$d = $get('description');
            $code = $get('itemCode');
            $dh = $this->normalizeHeader($d);
            if ($d === '' || str_starts_with($this->normalizeHeader($first), 'ukupno') || ($code === '' && (str_starts_with($dh, 'napomena') || str_starts_with($dh, 'ukupno') || str_starts_with($dh, 'pdv')))) {
                continue;
            }$rows[] = $this->row($get('category') ?: $cat, $code, $d, $get('description2'), $get('unit'), $get('qty') ?: '1', $get('price') ?: '0');
        }

return $rows;
    }

    private function normalizeHeader(mixed $v): string
    {
        $map = ['č' => 'c', 'ć' => 'c', 'ž' => 'z', 'š' => 's', 'đ' => 'd', 'Č' => 'c', 'Ć' => 'c', 'Ž' => 'z', 'Š' => 's', 'Đ' => 'd'];

        return trim(preg_replace('/[^a-z0-9]+/', ' ', strtolower(strtr((string) $v, $map))));
    }

    private function normalizePdfDescription(string $v): string
    {
        $v = preg_replace('/\bm\s+([123])\b/u', 'm$1', $v);
        $v = preg_replace('/\s+-(?=\p{L})/u', '-', $v);

        return str_ireplace('PRIRU BNICOM', 'PRIRUBNICOM', $v);
    }

    private function columnIndex(string $r): int
    {
        preg_match('/^[A-Za-z]+/', $r, $m);
        $n = 0;
        foreach (str_split(strtoupper($m[0] ?? 'A')) as $c) {
            $n = $n * 26 + ord($c) - 64;
        }

return max(0, $n - 1);
    }

    private function xml(string|false $x): DOMDocument
    {
        if ($x === false) {
            throw new RuntimeException('invalid_xlsx');
        }$d = new DOMDocument;
        $old = libxml_use_internal_errors(true);
        $ok = $d->loadXML($x, LIBXML_NONET);
        libxml_clear_errors();
        libxml_use_internal_errors($old);
        if (! $ok) {
            throw new RuntimeException('invalid_xlsx');
        }

return $d;
    }

    private function row(string $c, string $i, string $d, string $d2, string $u, string $q, string $p = '0'): array
    {
        return ['category' => $c, 'itemCode' => $i, 'description' => $d, 'description2' => $d2, 'unit' => $u, 'qty' => $q ?: '1', 'price' => $p ?: '0', 'altPrice1' => '', 'altPrice2' => '', 'altPrice3' => '', 'altDescription' => ''];
    }
}
