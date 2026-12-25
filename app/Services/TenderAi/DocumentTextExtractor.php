<?php

namespace App\Services\TenderAi;

use DOMDocument;
use DOMXPath;
use RuntimeException;
use ZipArchive;

/**
 * Pretvara Word, Excel i tekstualne dokumente u čisti tekst koji Claude čita.
 * PDF se ne pretvara: Claude ga čita direktno (tekst, tabele i skenirane stranice).
 */
class DocumentTextExtractor
{
    private const MAX_TEXT_BYTES = 4_000_000;

    public function extract(string $path, string $extension): string
    {
        $text = match ($extension) {
            'docx' => $this->docx($path),
            'xlsx' => $this->xlsx($path),
            'txt', 'csv' => $this->plain($path),
            default => throw new RuntimeException('unsupported_type'),
        };

        $text = trim(preg_replace("/\n{3,}/", "\n\n", str_replace("\r\n", "\n", $text)) ?? '');
        if ($text === '') {
            throw new RuntimeException('empty_document');
        }
        if (strlen($text) > self::MAX_TEXT_BYTES) {
            throw new RuntimeException('document_too_large');
        }

        return $text;
    }

    private function plain(string $path): string
    {
        $raw = (string) file_get_contents($path);
        $raw = preg_replace('/^\xEF\xBB\xBF/', '', $raw) ?? $raw;
        if (!mb_check_encoding($raw, 'UTF-8')) {
            // Stariji dokumenti iz regiona su često u Windows-1250.
            $converted = @iconv('Windows-1250', 'UTF-8//IGNORE', $raw);
            $raw = $converted !== false ? $converted : mb_convert_encoding($raw, 'UTF-8', 'ISO-8859-2');
        }

        return $raw;
    }

    private function docx(string $path): string
    {
        $zip = $this->openZip($path);
        $parts = ['word/document.xml'];
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $name = (string) $zip->getNameIndex($i);
            if (preg_match('#^word/(header|footer|footnotes|endnotes)\d*\.xml$#', $name)) {
                $parts[] = $name;
            }
        }

        $chunks = [];
        foreach (array_unique($parts) as $part) {
            $xml = $zip->getFromName($part);
            if ($xml === false) {
                continue;
            }
            $chunks[] = $this->wordXmlToText($xml);
        }
        $zip->close();

        if (!$chunks) {
            throw new RuntimeException('invalid_document');
        }

        return implode("\n\n", $chunks);
    }

    private function wordXmlToText(string $xml): string
    {
        $doc = $this->loadXml($xml);
        $xpath = new DOMXPath($doc);
        $xpath->registerNamespace('w', 'http://schemas.openxmlformats.org/wordprocessingml/2006/main');
        $body = $xpath->query('//w:body')->item(0) ?? $doc->documentElement;

        $lines = [];
        $this->walkWord($body, $xpath, $lines);

        return implode("\n", $lines);
    }

    /** Prolazi kroz paragrafe i tabele redom kojim se pojavljuju u dokumentu. */
    private function walkWord(\DOMNode $node, DOMXPath $xpath, array &$lines): void
    {
        foreach ($node->childNodes as $child) {
            if (!$child instanceof \DOMElement) {
                continue;
            }
            if ($child->localName === 'p') {
                $lines[] = $this->paragraphText($child, $xpath);
            } elseif ($child->localName === 'tbl') {
                foreach ($xpath->query('./w:tr', $child) as $row) {
                    $cells = [];
                    foreach ($xpath->query('./w:tc', $row) as $cell) {
                        $cellText = [];
                        foreach ($xpath->query('.//w:p', $cell) as $p) {
                            $cellText[] = $this->paragraphText($p, $xpath);
                        }
                        $cells[] = trim(implode(' ', array_filter($cellText, fn ($t) => $t !== '')));
                    }
                    $lines[] = '| '.implode(' | ', $cells).' |';
                }
                $lines[] = '';
            } else {
                $this->walkWord($child, $xpath, $lines);
            }
        }
    }

    private function paragraphText(\DOMNode $p, DOMXPath $xpath): string
    {
        $text = '';
        // Okvir s tekstom je u Wordu zapisan dvaput (novi i stari oblik, mc:Fallback): čita se jednom.
        $once = "[not(ancestor::*[local-name()='Fallback'])]";
        foreach ($xpath->query(".//w:t{$once} | .//w:tab{$once} | .//w:br{$once}", $p) as $node) {
            $text .= match ($node->localName) {
                't' => $node->textContent,
                'tab' => "\t",
                default => "\n",
            };
        }

        return trim($text);
    }

    private function xlsx(string $path): string
    {
        $zip = $this->openZip($path);
        $shared = [];
        if (($sharedXml = $zip->getFromName('xl/sharedStrings.xml')) !== false) {
            $doc = $this->loadXml($sharedXml);
            foreach ($doc->getElementsByTagName('si') as $si) {
                $parts = [];
                foreach ($si->getElementsByTagName('t') as $t) {
                    $parts[] = $t->textContent;
                }
                $shared[] = implode('', $parts);
            }
        }

        $sheetNames = $this->sheetNames($zip);
        $out = [];
        $index = 0;
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $name = (string) $zip->getNameIndex($i);
            if (!preg_match('#^xl/worksheets/sheet(\d+)\.xml$#', $name, $m)) {
                continue;
            }
            $index++;
            $xml = $zip->getFromName($name);
            if ($xml === false) {
                continue;
            }
            $rows = $this->sheetRows($xml, $shared);
            if (!$rows) {
                continue;
            }
            $title = $sheetNames[(int) $m[1] - 1] ?? ('List '.$index);
            $out[] = "## Radni list: {$title}\n".implode("\n", $rows);
        }
        $zip->close();

        if (!$out) {
            throw new RuntimeException('empty_document');
        }

        return implode("\n\n", $out);
    }

    private function sheetNames(ZipArchive $zip): array
    {
        $xml = $zip->getFromName('xl/workbook.xml');
        if ($xml === false) {
            return [];
        }
        $names = [];
        foreach ($this->loadXml($xml)->getElementsByTagName('sheet') as $sheet) {
            $names[] = $sheet->getAttribute('name');
        }

        return $names;
    }

    private function sheetRows(string $xml, array $shared): array
    {
        $doc = $this->loadXml($xml);
        $rows = [];
        foreach ($doc->getElementsByTagName('row') as $row) {
            $cells = [];
            foreach ($row->getElementsByTagName('c') as $cell) {
                $col = $this->columnIndex($cell->getAttribute('r'));
                $type = $cell->getAttribute('t');
                $value = '';
                if ($type === 'inlineStr') {
                    $value = $cell->textContent;
                } else {
                    $v = $cell->getElementsByTagName('v')->item(0);
                    $value = $v ? $v->textContent : '';
                    if ($type === 's') {
                        $value = $shared[(int) $value] ?? '';
                    }
                }
                $value = trim(preg_replace('/\s+/u', ' ', $value) ?? '');
                if ($value !== '') {
                    $cells[$col] = $value;
                }
            }
            if ($cells) {
                ksort($cells);
                $rows[] = implode("\t", $cells);
            }
        }

        return $rows;
    }

    private function columnIndex(string $ref): int
    {
        preg_match('/^[A-Z]+/', strtoupper($ref), $m);
        $n = 0;
        foreach (str_split($m[0] ?? 'A') as $ch) {
            $n = $n * 26 + ord($ch) - 64;
        }

        return max(0, $n - 1);
    }

    private function openZip(string $path): ZipArchive
    {
        $zip = new ZipArchive();
        if ($zip->open($path) !== true) {
            throw new RuntimeException('invalid_document');
        }

        return $zip;
    }

    private function loadXml(string $xml): DOMDocument
    {
        $doc = new DOMDocument();
        $previous = libxml_use_internal_errors(true);
        $ok = $doc->loadXML($xml, LIBXML_NONET | LIBXML_COMPACT | LIBXML_PARSEHUGE);
        libxml_clear_errors();
        libxml_use_internal_errors($previous);
        if (!$ok) {
            throw new RuntimeException('invalid_document');
        }

        return $doc;
    }
}
