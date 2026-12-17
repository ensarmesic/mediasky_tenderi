<?php

namespace App\Services\Offers;

use PhpOffice\PhpWord\Element\Section;
use PhpOffice\PhpWord\Element\Table;
use PhpOffice\PhpWord\IOFactory;
use PhpOffice\PhpWord\PhpWord;
use PhpOffice\PhpWord\SimpleType\Jc;
use PhpOffice\PhpWord\Style\Table as TableStyle;

/**
 * Word dokumenti koje aplikacija još pravi: obrazac za cijenu iz kalkulatora i nacrti dopisa.
 * (Obrasci za ponudu se popunjavaju direktno na originalnim PDF prilozima tenderske dokumentacije.)
 */
final class OfferDocuments
{
    private const FONT = 'Times New Roman';
    private const BLANK = '____________________';

    /**
     * Obrazac za cijenu ponude iz stavki kalkulatora (po lotovima).
     *
     * @param  array  $company  CompanyProfile::values()
     * @param  array  $tender  ['title', ...]
     * @param  array  $pricing  OfferPricing::fromTenderState() + 'discount_percent', 'payment_days'
     */
    public function priceDocument(array $company, array $tender, array $pricing): PhpWord
    {
        $word = new PhpWord();
        $word->setDefaultFontName(self::FONT);
        $word->setDefaultFontSize(11);
        $word->getSettings()->setThemeFontLang(new \PhpOffice\PhpWord\Style\Language('hr-HR'));
        $word->getDocInfo()->setCreator($company['name'] ?: 'MediaSky Tenderi');
        $section = $word->addSection(['marginTop' => 1000, 'marginBottom' => 1000, 'marginLeft' => 1100, 'marginRight' => 1100]);
        $this->priceForm($section, $company, $tender, $pricing);

        return $word;
    }

    /** Dopis (nacrt zahtjeva za pojašnjenje ili žalbe) kao Word dokument. */
    public function letter(string $text): PhpWord
    {
        $word = new PhpWord();
        $word->setDefaultFontName(self::FONT);
        $word->setDefaultFontSize(11);
        $section = $word->addSection(['marginTop' => 1100, 'marginBottom' => 1100, 'marginLeft' => 1300, 'marginRight' => 1300]);
        foreach (preg_split('/\R/u', str_replace("\r\n", "\n", $text)) as $line) {
            $section->addText($this->x(rtrim($line)), [], ['alignment' => Jc::BOTH, 'spaceAfter' => 60]);
        }

        return $word;
    }

    public function save(PhpWord $word, string $path): void
    {
        IOFactory::createWriter($word, 'Word2007')->save($path);
    }

    private function priceForm(Section $s, array $c, array $t, ?array $pricing): void
    {
        if (!$pricing || !$pricing['lots']) {
            throw new \InvalidArgumentException('no_pricing');
        }
        $discountPercent = (float) ($pricing['discount_percent'] ?? 0);
        $vatRate = (float) ($pricing['vat_rate'] ?? 17);
        $first = true;
        foreach ($pricing['lots'] as $lot) {
            if (!$first) {
                $s->addPageBreak();
            }
            $first = false;
            $this->title($s, 'OBRAZAC ZA CIJENU PONUDE');
            $heading = $t['title'] ?: ($pricing['name'] ?: '');
            if ($lot['label'] !== '') {
                $heading = trim($heading.' – '.$lot['label'], ' –');
            }
            $this->centered($s, $heading, ['bold' => true, 'italic' => true]);
            $s->addTextBreak();
            $this->line($s, 'Naziv ponuđača: ', $c['name'] ?: self::BLANK);
            $this->line($s, 'Ponuda broj: ', self::BLANK);
            $this->line($s, 'Datum: ', self::BLANK);
            $s->addTextBreak();

            $table = $this->table($s);
            $widths = [700, 4300, 700, 1200, 1300, 1500];
            $this->row($table, ['R. br.', 'Opis pozicije', 'JM', 'Količina', 'Jedinična cijena (KM)', 'Iznos bez PDV-a (KM)'], true, $widths);
            foreach ($lot['sections'] as $section) {
                if (count($lot['sections']) > 1 || $section['title'] !== 'Bez kategorije') {
                    $cell = $table->addRow()->addCell(array_sum($widths), ['gridSpan' => 6, 'bgColor' => 'EDEDED']);
                    $cell->addText($this->x($section['title']), ['bold' => true, 'size' => 10]);
                }
                foreach ($section['rows'] as $row) {
                    $this->row($table, [
                        $row['code'],
                        $row['description'],
                        $row['unit'],
                        OfferPricing::quantity($row['qty']),
                        OfferPricing::money($row['unit_price']),
                        OfferPricing::money($row['amount']),
                    ], false, $widths, [false, false, false, false, false, false], null, [Jc::CENTER, Jc::START, Jc::CENTER, Jc::END, Jc::END, Jc::END]);
                }
            }
            $totals = OfferPricing::totals($lot['net'], $discountPercent, $vatRate, (bool) $c['in_vat_system']);
            $sumWidths = [7000, 2700];
            $sum = $this->table($s);
            $this->row($sum, ['UKUPNO BEZ PDV-a (KM):', OfferPricing::money($totals['net'])], false, $sumWidths, [true, true], Jc::END);
            $this->row($sum, ['PROCENAT PONUĐENOG POPUSTA:', number_format($totals['discount_percent'], 2, ',', '.').' %'], false, $sumWidths, [true, false], Jc::END);
            $this->row($sum, ['IZNOS PONUĐENOG POPUSTA (KM):', OfferPricing::money($totals['discount'])], false, $sumWidths, [true, false], Jc::END);
            $this->row($sum, ['UKUPNA CIJENA SA PONUĐENIM POPUSTOM BEZ PDV-a (KM):', OfferPricing::money($totals['after_discount'])], false, $sumWidths, [true, true], Jc::END);
            $this->row($sum, ['IZNOS PDV-a '.rtrim(rtrim(number_format($vatRate, 2, ',', ''), '0'), ',').'% (KM):', $c['in_vat_system'] ? OfferPricing::money($totals['vat']) : ''], false, $sumWidths, [true, false], Jc::END);
            $this->row($sum, ['UKUPNO SA PDV-om (KM):', OfferPricing::money($totals['gross'])], false, $sumWidths, [true, true], Jc::END);
            $s->addTextBreak();
            [$whole, $cents] = AmountInWords::split($totals['gross']);
            $this->line($s, 'Slovima: ', AmountInWords::words($whole).' + '.str_pad((string) $cents, 2, '0', STR_PAD_LEFT).'/100 KM');
            $paymentDays = (int) ($pricing['payment_days'] ?? 0);
            $this->line($s, 'Rok plaćanja: ', ($paymentDays > 0 ? $paymentDays.' dana' : self::BLANK).' od dana prijema računa.');
            $this->signature($s, $c);
        }
    }

    private function title(Section $s, string $text, int $size = 14): void
    {
        $s->addText($this->x($text), ['bold' => true, 'size' => $size], ['alignment' => Jc::CENTER, 'spaceAfter' => 120]);
    }

    private function centered(Section $s, string $text, array $font = []): void
    {
        $s->addText($this->x($text), $font, ['alignment' => Jc::CENTER]);
    }

    private function line(Section $s, string $label, string $value): void
    {
        $run = $s->addTextRun();
        $run->addText($this->x($label), ['bold' => true]);
        $run->addText($this->x($value));
    }

    private function table(Section $s): Table
    {
        return $s->addTable(['borderSize' => 6, 'borderColor' => '000000', 'cellMargin' => 60, 'layout' => TableStyle::LAYOUT_FIXED]);
    }

    private function row(Table $table, array $cells, bool $header, array $widths, array $bold = [], ?string $align = null, array $aligns = []): void
    {
        $row = $table->addRow();
        foreach ($cells as $i => $text) {
            $cell = $row->addCell($widths[$i] ?? 2000, $header ? ['bgColor' => 'D9D9D9', 'valign' => 'center'] : ['valign' => 'top']);
            $paragraph = ['alignment' => $header ? Jc::CENTER : ($aligns[$i] ?? ($align && $i > 0 ? $align : Jc::START)), 'spaceAfter' => 0];
            $lines = explode("\n", (string) $text);
            foreach ($lines as $line) {
                $cell->addText($this->x($line), ['bold' => $header || ($bold[$i] ?? false), 'size' => $header ? 9 : 10], $paragraph);
            }
        }
    }

    private function signature(Section $s, array $c): void
    {
        $s->addTextBreak(2);
        $table = $s->addTable(['layout' => TableStyle::LAYOUT_FIXED]);
        $row = $table->addRow();
        $left = $row->addCell(4800, ['valign' => 'bottom']);
        $left->addText($this->x('Mjesto i datum: '.(trim($c['city']) !== '' ? $c['city'].', ' : '').'____________'));
        $right = $row->addCell(4900, ['valign' => 'bottom']);
        $right->addText($this->x('M.P.          Potpis ovlaštenog lica'), [], ['alignment' => Jc::END]);
        $right->addText($this->x('_____________________________'), [], ['alignment' => Jc::END]);
        $right->addText($this->x($c['director_name'] ? $c['director_name'].', '.$c['director_title'] : ''), ['size' => 9], ['alignment' => Jc::END]);
    }

    /** Escape za Word XML (PhpWord ne escapira automatski u svim verzijama). */
    private function x(string $text): string
    {
        return htmlspecialchars($text, ENT_QUOTES | ENT_XML1, 'UTF-8');
    }
}
