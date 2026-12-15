<?php

namespace App\Services\Spreadsheet;

use DOMDocument;
use DOMElement;
use DOMXPath;
use RuntimeException;
use ZipArchive;

/**
 * Pretvara Excel 2003 XML (SpreadsheetML), koji kalkulator generiše u pregledniku,
 * u pravi .xlsx (Office Open XML), bez vanjskih biblioteka.
 *
 * Podržano: više radnih listova, stilovi (font, boja pozadine, okviri, poravnanje,
 * prelamanje teksta, format broja), spojene ćelije, širine kolona, visine redova,
 * formule (R1C1 -> A1), zamrznuti redovi, orijentacija, margine, "fit to page" i zoom.
 */
final class SpreadsheetMlToXlsx
{
    private const SS = 'urn:schemas-microsoft-com:office:spreadsheet';

    private const X = 'urn:schemas-microsoft-com:office:excel';

    private DOMXPath $xpath;

    /** @var array<string, array> stil SpreadsheetML ID => svojstva */
    private array $styles = [];

    /** @var array<string, int> ključ stila => indeks u cellXfs */
    private array $xfIndex = [];

    private array $fonts = [];

    private array $fills = [];

    private array $borders = [];

    private array $numFmts = [];

    private array $xfs = [];

    public static function convert(string $xml): string
    {
        return (new self)->run($xml);
    }

    private function run(string $xml): string
    {
        $dom = new DOMDocument;
        $previous = libxml_use_internal_errors(true);
        // LIBXML_NONET: bez mrežnih zahtjeva; vanjski entiteti se ne učitavaju (zaštita od XXE).
        $loaded = $dom->loadXML($xml, LIBXML_NONET | LIBXML_COMPACT);
        libxml_clear_errors();
        libxml_use_internal_errors($previous);
        if (!$loaded || $dom->documentElement?->localName !== 'Workbook') {
            throw new RuntimeException('invalid_spreadsheet_xml');
        }

        $this->xpath = new DOMXPath($dom);
        $this->xpath->registerNamespace('ss', self::SS);
        $this->xpath->registerNamespace('x', self::X);

        $this->readStyles();
        $this->fonts = [$this->fontXml([])];
        $this->fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
        $this->borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
        $this->xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
        $this->xfIndex = ['' => 0];

        $sheets = [];
        $names = [];
        foreach ($this->elements('/ss:Workbook/ss:Worksheet') as $index => $worksheet) {
            $name = $this->sheetName((string) $worksheet->getAttributeNS(self::SS, 'Name'), $index, $names);
            $names[] = $name;
            $sheets[] = ['name' => $name, 'xml' => $this->sheetXml($worksheet)];
        }
        if ($sheets === []) {
            throw new RuntimeException('invalid_spreadsheet_xml');
        }

        return $this->package($sheets);
    }

    /**
     * Elementi koje vraća XPath upit (samo DOMElement, radi tipova).
     *
     * @return list<DOMElement>
     */
    private function elements(string $query, ?\DOMNode $context = null): array
    {
        $found = [];
        foreach ($this->xpath->query($query, $context) ?: [] as $node) {
            if ($node instanceof DOMElement) {
                $found[] = $node;
            }
        }

        return $found;
    }

    // ---------------------------------------------------------------- stilovi

    private function readStyles(): void
    {
        $default = [];
        foreach ($this->elements('/ss:Workbook/ss:Styles/ss:Style') as $style) {
            $id = (string) $style->getAttributeNS(self::SS, 'ID');
            $props = $this->styleProps($style);
            if ($id === 'Default') {
                $default = $props;
            }
            $this->styles[$id] = $props;
        }
        // Svaki stil nasljeđuje "Default" (Normal) za svojstva koja sam ne zadaje.
        foreach ($this->styles as $id => $props) {
            $this->styles[$id] = array_replace_recursive($default, $props);
        }
        $this->styles[''] = $default;
    }

    private function styleProps(DOMElement $style): array
    {
        $props = [];
        foreach ($style->childNodes as $node) {
            if (!$node instanceof DOMElement) {
                continue;
            }
            $attr = fn (string $name) => $node->hasAttributeNS(self::SS, $name) ? (string) $node->getAttributeNS(self::SS, $name) : null;
            switch ($node->localName) {
                case 'Font':
                    $props['font'] = array_filter([
                        'name' => $attr('FontName'),
                        'size' => $attr('Size'),
                        'bold' => $attr('Bold') === '1' ? true : null,
                        'italic' => $attr('Italic') === '1' ? true : null,
                        'underline' => $attr('Underline') !== null && $attr('Underline') !== 'None' ? true : null,
                        'color' => $attr('Color'),
                    ], fn ($v) => $v !== null);
                    break;
                case 'Interior':
                    if ($attr('Color') !== null && ($attr('Pattern') ?? 'Solid') !== 'None') {
                        $props['fill'] = $attr('Color');
                    }
                    break;
                case 'Alignment':
                    $props['align'] = array_filter([
                        'horizontal' => $attr('Horizontal'),
                        'vertical' => $attr('Vertical'),
                        'wrap' => $attr('WrapText') === '1' ? true : null,
                    ], fn ($v) => $v !== null);
                    break;
                case 'Borders':
                    $borders = [];
                    foreach ($node->childNodes as $border) {
                        if ($border instanceof DOMElement && $border->localName === 'Border') {
                            $position = strtolower((string) $border->getAttributeNS(self::SS, 'Position'));
                            $line = (string) $border->getAttributeNS(self::SS, 'LineStyle');
                            if ($line !== '' && $line !== 'None') {
                                $borders[$position] = [
                                    'weight' => (int) ($border->getAttributeNS(self::SS, 'Weight') ?: 1),
                                    'line' => $line,
                                    'color' => (string) $border->getAttributeNS(self::SS, 'Color'),
                                ];
                            }
                        }
                    }
                    $props['borders'] = $borders;
                    break;
                case 'NumberFormat':
                    if ($attr('Format') !== null) {
                        $props['numFmt'] = $attr('Format');
                    }
                    break;
            }
        }

        return $props;
    }

    private function xfFor(string $styleId): int
    {
        if (isset($this->xfIndex[$styleId])) {
            return $this->xfIndex[$styleId];
        }
        $props = $this->styles[$styleId] ?? $this->styles[''];

        $fontId = $this->register($this->fonts, $this->fontXml($props['font'] ?? []));
        $fillId = isset($props['fill'])
            ? $this->register($this->fills, '<fill><patternFill patternType="solid"><fgColor rgb="'.$this->argb($props['fill']).'"/><bgColor indexed="64"/></patternFill></fill>')
            : 0;
        $borderId = $this->register($this->borders, $this->borderXml($props['borders'] ?? []));
        $numFmtId = $this->numFmtId($props['numFmt'] ?? null);

        $align = $props['align'] ?? [];
        $alignment = '';
        if ($align !== []) {
            $alignment = '<alignment'
                .(isset($align['horizontal']) ? ' horizontal="'.$this->horizontal($align['horizontal']).'"' : '')
                .(isset($align['vertical']) ? ' vertical="'.$this->vertical($align['vertical']).'"' : '')
                .(!empty($align['wrap']) ? ' wrapText="1"' : '')
                .'/>';
        }

        $xf = '<xf numFmtId="'.$numFmtId.'" fontId="'.$fontId.'" fillId="'.$fillId.'" borderId="'.$borderId.'" xfId="0"'
            .($numFmtId ? ' applyNumberFormat="1"' : '')
            .($fontId ? ' applyFont="1"' : '')
            .($fillId ? ' applyFill="1"' : '')
            .($borderId ? ' applyBorder="1"' : '')
            .($alignment !== '' ? ' applyAlignment="1">'.$alignment.'</xf>' : '/>');

        return $this->xfIndex[$styleId] = $this->register($this->xfs, $xf);
    }

    private function register(array &$list, string $xml): int
    {
        $index = array_search($xml, $list, true);
        if ($index === false) {
            $list[] = $xml;
            $index = count($list) - 1;
        }

        return $index;
    }

    private function fontXml(array $font): string
    {
        return '<font>'
            .(!empty($font['bold']) ? '<b/>' : '')
            .(!empty($font['italic']) ? '<i/>' : '')
            .(!empty($font['underline']) ? '<u/>' : '')
            .'<sz val="'.$this->e((string) ($font['size'] ?? '11')).'"/>'
            .(isset($font['color']) ? '<color rgb="'.$this->argb($font['color']).'"/>' : '<color theme="1"/>')
            .'<name val="'.$this->e($font['name'] ?? 'Calibri').'"/>'
            .'<family val="2"/></font>';
    }

    private function borderXml(array $borders): string
    {
        $side = function (string $name) use ($borders) {
            if (!isset($borders[$name])) {
                return "<{$name}/>";
            }
            $b = $borders[$name];
            $style = match (true) {
                $b['line'] === 'Dash' => 'dashed',
                $b['line'] === 'Dot' => 'dotted',
                $b['line'] === 'Double' => 'double',
                $b['weight'] >= 3 => 'thick',
                $b['weight'] === 2 => 'medium',
                default => 'thin',
            };
            $color = $b['color'] !== '' ? '<color rgb="'.$this->argb($b['color']).'"/>' : '<color auto="1"/>';

            return "<{$name} style=\"{$style}\">{$color}</{$name}>";
        };

        return '<border>'.$side('left').$side('right').$side('top').$side('bottom').'<diagonal/></border>';
    }

    private function numFmtId(?string $format): int
    {
        if ($format === null || $format === '' || $format === 'General') {
            return 0;
        }
        $builtIn = ['0' => 1, '0.00' => 2, '#,##0' => 3, '#,##0.00' => 4, 'Percent' => 10, '0%' => 9, '0.00%' => 10, 'Fixed' => 2, 'Standard' => 4];
        if (isset($builtIn[$format])) {
            return $builtIn[$format];
        }
        if (!isset($this->numFmts[$format])) {
            $this->numFmts[$format] = 164 + count($this->numFmts);
        }

        return $this->numFmts[$format];
    }

    private function horizontal(string $value): string
    {
        return match ($value) {
            'Left' => 'left', 'Center' => 'center', 'Right' => 'right', 'Justify' => 'justify',
            'CenterAcrossSelection' => 'centerContinuous', 'Fill' => 'fill', default => 'general',
        };
    }

    private function vertical(string $value): string
    {
        return match ($value) {
            'Top' => 'top', 'Center' => 'center', 'Justify' => 'justify', default => 'bottom',
        };
    }

    private function argb(string $color): string
    {
        $hex = strtoupper(ltrim(trim($color), '#'));
        if (strlen($hex) === 3) {
            $hex = $hex[0].$hex[0].$hex[1].$hex[1].$hex[2].$hex[2];
        }

        return preg_match('/^[0-9A-F]{6}$/', $hex) ? 'FF'.$hex : 'FF000000';
    }

    // ---------------------------------------------------------------- radni list

    private function sheetXml(DOMElement $worksheet): string
    {
        $table = $this->xpath->query('ss:Table', $worksheet)->item(0);
        $cols = [];
        $rows = [];
        $merges = [];
        $defaultRowHeight = 15.0;

        if ($table instanceof DOMElement) {
            if ($table->hasAttributeNS(self::SS, 'DefaultRowHeight')) {
                $defaultRowHeight = (float) $table->getAttributeNS(self::SS, 'DefaultRowHeight');
            }

            $colIndex = 0;
            foreach ($this->elements('ss:Column', $table) as $column) {
                $colIndex = $column->hasAttributeNS(self::SS, 'Index') ? (int) $column->getAttributeNS(self::SS, 'Index') : $colIndex + 1;
                $span = (int) ($column->getAttributeNS(self::SS, 'Span') ?: 0);
                $width = (float) ($column->getAttributeNS(self::SS, 'Width') ?: 48);
                $hidden = $column->getAttributeNS(self::SS, 'Hidden') === '1';
                $cols[] = '<col min="'.$colIndex.'" max="'.($colIndex + $span).'" width="'.$this->colWidth($width).'" customWidth="1"'.($hidden ? ' hidden="1"' : '').'/>';
                $colIndex += $span;
            }

            $rowIndex = 0;
            foreach ($this->elements('ss:Row', $table) as $row) {
                $rowIndex = $row->hasAttributeNS(self::SS, 'Index') ? (int) $row->getAttributeNS(self::SS, 'Index') : $rowIndex + 1;
                $cells = [];
                $col = 0;
                foreach ($this->elements('ss:Cell', $row) as $cell) {
                    $col = $cell->hasAttributeNS(self::SS, 'Index') ? (int) $cell->getAttributeNS(self::SS, 'Index') : $col + 1;
                    $across = (int) ($cell->getAttributeNS(self::SS, 'MergeAcross') ?: 0);
                    $down = (int) ($cell->getAttributeNS(self::SS, 'MergeDown') ?: 0);
                    $styleId = (string) $cell->getAttributeNS(self::SS, 'StyleID');
                    $cells[] = $this->cellXml($cell, $rowIndex, $col, $styleId);
                    if ($across > 0 || $down > 0) {
                        $merges[] = self::ref($rowIndex, $col).':'.self::ref($rowIndex + $down, $col + $across);
                        // Spojene ćelije nose isti stil (okviri cijelog spojenog polja).
                        for ($c = $col + 1; $c <= $col + $across; $c++) {
                            $cells[] = '<c r="'.self::ref($rowIndex, $c).'" s="'.$this->xfFor($styleId).'"/>';
                        }
                    }
                    $col += $across;
                }
                $height = $row->hasAttributeNS(self::SS, 'Height') ? (float) $row->getAttributeNS(self::SS, 'Height') : null;
                $attrs = ' r="'.$rowIndex.'"'.($height !== null ? ' ht="'.$height.'" customHeight="1"' : '');
                $rows[] = $cells === [] ? "<row{$attrs}/>" : "<row{$attrs}>".implode('', $cells).'</row>';
            }
        }

        $options = $this->xpath->query('x:WorksheetOptions', $worksheet)->item(0);
        $opt = fn (string $path) => $options ? $this->xpath->query($path, $options)->item(0) : null;

        $frozenRows = (int) ($opt('x:SplitHorizontal')?->textContent ?? 0);
        $frozenCols = (int) ($opt('x:SplitVertical')?->textContent ?? 0);
        $zoom = (int) ($opt('x:Zoom')?->textContent ?? 100);
        $fitToPage = $opt('x:FitToPage') !== null;
        $fitWidth = $opt('x:Print/x:FitWidth')?->textContent;
        $fitHeight = $opt('x:Print/x:FitHeight')?->textContent;
        $paper = $opt('x:Print/x:PaperSizeIndex')?->textContent;
        $layout = $opt('x:PageSetup/x:Layout');
        $landscape = $layout instanceof DOMElement && $layout->getAttributeNS(self::X, 'Orientation') === 'Landscape';
        $margins = $opt('x:PageSetup/x:PageMargins');
        $header = $opt('x:PageSetup/x:Header');
        $footer = $opt('x:PageSetup/x:Footer');
        $margin = fn (?\DOMNode $node, string $name, string $fallback) => $node instanceof DOMElement && $node->hasAttributeNS(self::X, $name) ? (string) (float) $node->getAttributeNS(self::X, $name) : $fallback;

        $pane = '';
        if ($frozenRows > 0 || $frozenCols > 0) {
            $topLeft = self::ref($frozenRows + 1, $frozenCols + 1);
            $activePane = $frozenRows > 0 && $frozenCols > 0 ? 'bottomRight' : ($frozenRows > 0 ? 'bottomLeft' : 'topRight');
            $pane = '<pane'.($frozenCols > 0 ? ' xSplit="'.$frozenCols.'"' : '').($frozenRows > 0 ? ' ySplit="'.$frozenRows.'"' : '')
                .' topLeftCell="'.$topLeft.'" activePane="'.$activePane.'" state="frozen"/>'
                .'<selection pane="'.$activePane.'" activeCell="'.$topLeft.'" sqref="'.$topLeft.'"/>';
        }

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            .($fitToPage ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : '')
            .'<sheetViews><sheetView workbookViewId="0"'.($zoom !== 100 && $zoom > 9 ? ' zoomScale="'.$zoom.'" zoomScaleNormal="'.$zoom.'"' : '').'>'.$pane.'</sheetView></sheetViews>'
            .'<sheetFormatPr defaultRowHeight="'.$defaultRowHeight.'" customHeight="1"/>'
            .($cols !== [] ? '<cols>'.implode('', $cols).'</cols>' : '')
            .'<sheetData>'.implode('', $rows).'</sheetData>'
            .($merges !== [] ? '<mergeCells count="'.count($merges).'">'.implode('', array_map(fn ($m) => '<mergeCell ref="'.$m.'"/>', $merges)).'</mergeCells>' : '')
            .'<pageMargins left="'.$margin($margins, 'Left', '0.7').'" right="'.$margin($margins, 'Right', '0.7').'" top="'.$margin($margins, 'Top', '0.75').'" bottom="'.$margin($margins, 'Bottom', '0.75').'" header="'.$margin($header, 'Margin', '0.3').'" footer="'.$margin($footer, 'Margin', '0.3').'"/>'
            .'<pageSetup'.(ctype_digit((string) $paper) ? ' paperSize="'.$paper.'"' : '').($landscape ? ' orientation="landscape"' : '')
            .($fitToPage ? ' fitToWidth="'.(ctype_digit((string) $fitWidth) ? $fitWidth : '1').'" fitToHeight="'.(ctype_digit((string) $fitHeight) ? $fitHeight : '0').'"' : '').'/>'
            .'</worksheet>';
    }

    private function cellXml(DOMElement $cell, int $row, int $col, string $styleId): string
    {
        $ref = self::ref($row, $col);
        $style = ' s="'.$this->xfFor($styleId).'"';
        $data = $this->xpath->query('ss:Data', $cell)->item(0);
        $formula = $cell->hasAttributeNS(self::SS, 'Formula') ? self::formulaToA1((string) $cell->getAttributeNS(self::SS, 'Formula'), $row, $col) : null;
        $type = $data instanceof DOMElement ? (string) $data->getAttributeNS(self::SS, 'Type') : '';
        $value = $data instanceof DOMElement ? $data->textContent : '';

        if ($formula !== null) {
            $cached = $type === 'Number' && is_numeric($value) ? '<v>'.$this->number($value).'</v>' : '';

            // U .xlsx se formula zapisuje bez vodećeg "=".
            return '<c r="'.$ref.'"'.$style.'><f>'.$this->e(ltrim($formula, '=')).'</f>'.$cached.'</c>';
        }
        if (!$data instanceof DOMElement) {
            return '<c r="'.$ref.'"'.$style.'/>';
        }
        if ($type === 'Number' && is_numeric(trim($value))) {
            return '<c r="'.$ref.'"'.$style.'><v>'.$this->number($value).'</v></c>';
        }
        if ($type === 'Boolean') {
            return '<c r="'.$ref.'"'.$style.' t="b"><v>'.(trim($value) === '1' ? '1' : '0').'</v></c>';
        }
        if ($value === '') {
            return '<c r="'.$ref.'"'.$style.'/>';
        }

        return '<c r="'.$ref.'"'.$style.' t="inlineStr"><is><t xml:space="preserve">'.$this->e($value).'</t></is></c>';
    }

    private function number(string $value): string
    {
        $n = (float) trim($value);

        if (!is_finite($n)) {
            return '0';
        }
        $text = rtrim(rtrim(sprintf('%.10F', $n), '0'), '.');

        return $text !== '' && $text !== '-0' ? $text : '0';
    }

    /** Širina kolone: SpreadsheetML zadaje tačke, xlsx broj znakova (≈ 7 px po znaku + 5 px). */
    private function colWidth(float $points): string
    {
        $pixels = $points * 96 / 72;

        return (string) round(max(1, ($pixels - 5) / 7 + 0.71), 2);
    }

    /**
     * Formula iz R1C1 zapisa (npr. "=RC[-2]*RC[-1]", "=SUM(R5C7:R9C7)") u A1 zapis ("=E7*F7", "=SUM(G5:G9)").
     */
    public static function formulaToA1(string $formula, int $row, int $col): string
    {
        $formula = ltrim($formula);
        $body = str_starts_with($formula, '=') ? substr($formula, 1) : $formula;
        $parts = preg_split('/("(?:[^"]|"")*")/', $body, -1, PREG_SPLIT_DELIM_CAPTURE);
        foreach ($parts as $i => $part) {
            if ($i % 2 === 1) {
                continue; // tekst u navodnicima se ne dira
            }
            $parts[$i] = preg_replace_callback(
                '/(?<![A-Za-z0-9_.])R(\[-?\d+\]|\d+)?C(\[-?\d+\]|\d+)?(?![A-Za-z0-9_(])/',
                function (array $m) use ($row, $col) {
                    $r = self::axis($m[1] ?? '', $row);
                    $c = self::axis($m[2] ?? '', $col);

                    return self::ref(max(1, $r), max(1, $c));
                },
                $part,
            );
        }

        return '='.implode('', $parts);
    }

    private static function axis(string $token, int $current): int
    {
        if ($token === '') {
            return $current;
        }
        if ($token[0] === '[') {
            return $current + (int) trim($token, '[]');
        }

        return (int) $token;
    }

    public static function ref(int $row, int $col): string
    {
        $letters = '';
        while ($col > 0) {
            $mod = ($col - 1) % 26;
            $letters = chr(65 + $mod).$letters;
            $col = intdiv($col - 1, 26);
        }

        return $letters.$row;
    }

    // ---------------------------------------------------------------- paket

    private function sheetName(string $name, int $index, array $taken): string
    {
        $name = trim(preg_replace('/[\[\]\*\?\/\\\\:]/', ' ', $name) ?? '');
        $name = mb_substr($name !== '' ? $name : 'List'.($index + 1), 0, 31);
        $base = $name;
        $n = 2;
        while (in_array(mb_strtolower($name), array_map('mb_strtolower', $taken), true)) {
            $suffix = ' ('.$n++.')';
            $name = mb_substr($base, 0, 31 - mb_strlen($suffix)).$suffix;
        }

        return $name;
    }

    private function package(array $sheets): string
    {
        $path = tempnam(sys_get_temp_dir(), 'xlsx');
        $zip = new ZipArchive;
        if ($zip->open($path, ZipArchive::OVERWRITE) !== true) {
            throw new RuntimeException('xlsx_write_failed');
        }

        $overrides = '';
        $workbookSheets = '';
        $relationships = '';
        foreach ($sheets as $i => $sheet) {
            $n = $i + 1;
            $zip->addFromString("xl/worksheets/sheet{$n}.xml", $sheet['xml']);
            $overrides .= '<Override PartName="/xl/worksheets/sheet'.$n.'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
            $workbookSheets .= '<sheet name="'.$this->e($sheet['name']).'" sheetId="'.$n.'" r:id="rId'.$n.'"/>';
            $relationships .= '<Relationship Id="rId'.$n.'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet'.$n.'.xml"/>';
        }
        $stylesRel = count($sheets) + 1;

        $zip->addFromString('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            .'<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            .'<Default Extension="xml" ContentType="application/xml"/>'
            .'<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            .'<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            .'<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
            .'<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'
            .$overrides.'</Types>');
        $zip->addFromString('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            .'<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            .'<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
            .'<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>'
            .'</Relationships>');
        $zip->addFromString('docProps/core.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
            .'<dc:creator>MediaSky Tenderi</dc:creator>'
            .'<dcterms:created xsi:type="dcterms:W3CDTF">'.gmdate('Y-m-d\TH:i:s\Z').'</dcterms:created>'
            .'</cp:coreProperties>');
        $zip->addFromString('docProps/app.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>MediaSky Tenderi</Application></Properties>');
        $zip->addFromString('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            .'<bookViews><workbookView/></bookViews><sheets>'.$workbookSheets.'</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>');
        $zip->addFromString('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'.$relationships
            .'<Relationship Id="rId'.$stylesRel.'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
            .'</Relationships>');
        $zip->addFromString('xl/styles.xml', $this->stylesXml());
        $zip->close();

        $bytes = (string) file_get_contents($path);
        @unlink($path);

        return $bytes;
    }

    private function stylesXml(): string
    {
        $numFmts = '';
        foreach ($this->numFmts as $code => $id) {
            $numFmts .= '<numFmt numFmtId="'.$id.'" formatCode="'.$this->e($code).'"/>';
        }

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            .($numFmts !== '' ? '<numFmts count="'.count($this->numFmts).'">'.$numFmts.'</numFmts>' : '')
            .'<fonts count="'.count($this->fonts).'">'.implode('', $this->fonts).'</fonts>'
            .'<fills count="'.count($this->fills).'">'.implode('', $this->fills).'</fills>'
            .'<borders count="'.count($this->borders).'">'.implode('', $this->borders).'</borders>'
            .'<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            .'<cellXfs count="'.count($this->xfs).'">'.implode('', $this->xfs).'</cellXfs>'
            .'<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
            .'</styleSheet>';
    }

    private function e(string $value): string
    {
        // Kontrolni znakovi nisu dozvoljeni u XML-u.
        $value = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F]/', '', $value) ?? '';

        return htmlspecialchars($value, ENT_XML1 | ENT_QUOTES, 'UTF-8');
    }
}
