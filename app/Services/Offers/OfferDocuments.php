<?php

namespace App\Services\Offers;

use PhpOffice\PhpWord\Element\Section;
use PhpOffice\PhpWord\Element\Table;
use PhpOffice\PhpWord\IOFactory;
use PhpOffice\PhpWord\PhpWord;
use PhpOffice\PhpWord\SimpleType\Jc;
use PhpOffice\PhpWord\Style\Table as TableStyle;

/**
 * Word obrasci za ponudu, popunjeni podacima firme i tendera.
 * Tekst prati modele iz Uputstva za pripremu modela tenderske dokumentacije i ponuda (Sl. glasnik BiH 90/14, 20/15).
 */
final class OfferDocuments
{
    public const FORMS = [
        'ponuda' => ['Obrazac za dostavljanje ponude', 'obrazac-za-dostavljanje-ponude'],
        'izjava-45' => ['Izjava o ispunjenosti uslova iz čl. 45 ZJN', 'izjava-clan-45'],
        'izjava-52' => ['Izjava iz čl. 52 ZJN (antikorupcijska)', 'izjava-clan-52'],
        'izjava-osoblje' => ['Izjava o zaposlenom i angažovanom osoblju (čl. 51 ZJN)', 'izjava-osoblje'],
        'povjerljive' => ['Obrazac za povjerljive informacije', 'povjerljive-informacije'],
        'sadrzaj' => ['Sadržaj ponude', 'sadrzaj-ponude'],
        'cijena' => ['Obrazac za cijenu ponude', 'obrazac-za-cijenu'],
    ];

    private const FONT = 'Times New Roman';
    private const BLANK = '____________________';

    /**
     * @param  array  $company  CompanyProfile::values()
     * @param  array  $tender  ['title','number','authority','lots'=>[], 'validity_days'=>int, 'documents'=>[]]
     * @param  array|null  $pricing  OfferPricing::fromTenderState() + 'discount_percent', 'payment_days'
     */
    public function build(string $form, array $company, array $tender, ?array $pricing = null): PhpWord
    {
        $word = new PhpWord();
        $word->setDefaultFontName(self::FONT);
        $word->setDefaultFontSize(11);
        $word->getSettings()->setThemeFontLang(new \PhpOffice\PhpWord\Style\Language('hr-HR'));
        $word->getDocInfo()->setCreator($company['name'] ?: 'MediaSky Tenderi');
        $section = $word->addSection(['marginTop' => 1000, 'marginBottom' => 1000, 'marginLeft' => 1100, 'marginRight' => 1100]);

        match ($form) {
            'ponuda' => $this->offerForm($section, $company, $tender, $pricing),
            'izjava-45' => $this->statement45($section, $company, $tender),
            'izjava-52' => $this->statement52($section, $company, $tender),
            'izjava-osoblje' => $this->statementStaff($section, $company, $tender),
            'povjerljive' => $this->confidential($section, $company),
            'sadrzaj' => $this->contents($section, $company, $tender),
            'cijena' => $this->priceForm($section, $company, $tender, $pricing),
            default => throw new \InvalidArgumentException('unknown_form'),
        };

        return $word;
    }

    /**
     * Obrazac iz tenderske dokumentacije (šablon iz FormTemplates), popunjen podacima.
     * Obrazac za cijenu se ponavlja za svaki lot iz kalkulatora, s iznosima tog lota.
     */
    public function buildFromTemplate(array $form, array $company, array $tender, ?array $pricing = null): PhpWord
    {
        $word = new PhpWord();
        $word->setDefaultFontName(self::FONT);
        $word->setDefaultFontSize(11);
        $word->getSettings()->setThemeFontLang(new \PhpOffice\PhpWord\Style\Language('hr-HR'));
        $word->getDocInfo()->setCreator($company['name'] ?: 'MediaSky Tenderi');
        $section = $word->addSection(['marginTop' => 1000, 'marginBottom' => 1000, 'marginLeft' => 1100, 'marginRight' => 1100]);

        $hasPriceTable = in_array('price_table', array_column($form['blocks'], 'type'), true);
        if ($hasPriceTable && (!$pricing || !$pricing['lots'])) {
            throw new \InvalidArgumentException('no_pricing');
        }
        $discount = (float) ($pricing['discount_percent'] ?? 0);
        $vatRate = (float) ($pricing['vat_rate'] ?? 17);
        $inVat = (bool) ($company['in_vat_system'] ?? true);

        if ($hasPriceTable) {
            $first = true;
            foreach ($pricing['lots'] as $lot) {
                if (!$first) {
                    $section->addPageBreak();
                }
                $first = false;
                $totals = OfferPricing::totals($lot['net'], $discount, $vatRate, $inVat);
                $label = $lot['label'] ?? ($lot['lot'] !== '' ? 'LOT '.$lot['lot'] : '');
                $this->templateBlocks($section, $form['blocks'], FormTemplates::values($company, $tender, $totals, $pricing, $label), $lot);
            }

            return $word;
        }

        $totals = null;
        if ($pricing && $pricing['lots']) {
            $totals = OfferPricing::totals(array_sum(array_column($pricing['lots'], 'net')), $discount, $vatRate, $inVat);
        }
        $this->templateBlocks($section, $form['blocks'], FormTemplates::values($company, $tender, $totals, $pricing), null);

        return $word;
    }

    private function templateBlocks(Section $s, array $blocks, array $values, ?array $lot): void
    {
        $fill = fn (string $text) => FormTemplates::fill($text, $values);
        foreach ($blocks as $block) {
            switch ($block['type']) {
                case 'heading':
                    $this->title($s, $fill($block['text']), 13);
                    break;
                case 'paragraph':
                    foreach (preg_split('/\R/u', $fill($block['text'])) as $line) {
                        $s->addText($this->x($line), [], ['alignment' => Jc::BOTH, 'spaceAfter' => 80]);
                    }
                    break;
                case 'note':
                    $s->addText($this->x($fill($block['text'])), ['size' => 8, 'italic' => true]);
                    break;
                case 'fields':
                    $table = $this->table($s);
                    foreach ($block['rows'] as $row) {
                        $this->row($table, [$fill($row['label']), $fill($row['value'])], false, [3600, 6100], [true, false]);
                    }
                    $s->addTextBreak();
                    break;
                case 'checkboxes':
                    foreach ($block['items'] as $item) {
                        $s->addText($this->x('☐  '.$fill($item)), [], ['indentation' => ['left' => 400], 'spaceAfter' => 60]);
                    }
                    break;
                case 'table':
                    $count = max(1, count($block['columns']), ...array_map('count', $block['cells'] ?: [[]]));
                    $widths = array_fill(0, $count, (int) floor(9700 / $count));
                    $table = $this->table($s);
                    if ($block['columns']) {
                        $this->row($table, array_pad(array_map($fill, $block['columns']), $count, ''), true, $widths);
                    }
                    foreach ($block['cells'] as $cells) {
                        $this->row($table, array_pad(array_map($fill, $cells), $count, ''), false, $widths);
                    }
                    $s->addTextBreak();
                    break;
                case 'price_table':
                    $this->templatePriceTable($s, $block, $lot);
                    break;
                case 'signature':
                    $s->addTextBreak(2);
                    $table = $s->addTable(['layout' => TableStyle::LAYOUT_FIXED]);
                    $row = $table->addRow();
                    $row->addCell(4800, ['valign' => 'bottom'])->addText($this->x('Mjesto i datum: '.(trim((string) $values['mjesto']) !== '' ? $values['mjesto'].', ' : '').'____________'));
                    $right = $row->addCell(4900, ['valign' => 'bottom']);
                    $right->addText($this->x($fill($block['text']) ?: 'M.P.          Potpis ovlaštenog lica'), [], ['alignment' => Jc::END]);
                    $right->addText($this->x('_____________________________'), [], ['alignment' => Jc::END]);
                    $signer = trim($values['firma.ovlasteno_lice'].($values['firma.funkcija'] !== '' ? ', '.$values['firma.funkcija'] : ''), ', ');
                    $right->addText($this->x($signer), ['size' => 9], ['alignment' => Jc::END]);
                    break;
            }
        }
    }

    /** Stavke iz kalkulatora u kolonama kako ih traži obrazac iz TD. */
    private function templatePriceTable(Section $s, array $block, ?array $lot): void
    {
        $columns = $block['columns'];
        $map = $block['price_columns'];
        $count = max(1, count($columns));
        $weights = array_map(fn ($kind) => match ($kind) { 'description' => 4, 'code', 'unit' => 0.8, default => 1.2 }, array_pad($map, $count, 'other'));
        $sumWeights = array_sum($weights);
        $widths = array_map(fn ($w) => (int) floor(9700 * $w / $sumWeights), $weights);
        $aligns = array_map(fn ($kind) => match ($kind) { 'qty', 'unit_price', 'amount' => Jc::END, 'code', 'unit' => Jc::CENTER, default => Jc::START }, array_pad($map, $count, 'other'));

        $table = $this->table($s);
        $this->row($table, $columns, true, $widths);
        foreach ($lot['sections'] ?? [] as $section) {
            if (count($lot['sections']) > 1 || $section['title'] !== 'Bez kategorije') {
                $table->addRow()->addCell(array_sum($widths), ['gridSpan' => $count, 'bgColor' => 'EDEDED'])
                    ->addText($this->x($section['title']), ['bold' => true, 'size' => 10]);
            }
            foreach ($section['rows'] as $row) {
                $cells = array_map(fn ($kind) => match ($kind) {
                    'code' => $row['code'],
                    'description' => $row['description'],
                    'unit' => $row['unit'],
                    'qty' => OfferPricing::quantity($row['qty']),
                    'unit_price' => OfferPricing::money($row['unit_price']),
                    'amount' => OfferPricing::money($row['amount']),
                    default => '',
                }, array_pad($map, $count, 'other'));
                $this->row($table, $cells, false, $widths, [], null, $aligns);
            }
        }
        $s->addTextBreak();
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

    /* ---------------------------------------------------------------- obrasci */

    private function offerForm(Section $s, array $c, array $t, ?array $pricing): void
    {
        $this->title($s, 'OBRAZAC ZA DOSTAVLJANJE PONUDE');
        $this->centered($s, $t['title'] ?: self::BLANK, ['bold' => true, 'italic' => true]);
        $s->addTextBreak();
        $this->line($s, 'Broj nabavke: ', $t['number'] ?: self::BLANK);
        $this->line($s, 'Broj obavještenja sa Portala JN: ', ($t['notice_number'] ?? '') ?: self::BLANK);
        $s->addTextBreak();
        $this->bold($s, 'UGOVORNI ORGAN:');
        $s->addText($this->x($t['authority'] ?: self::BLANK));
        $s->addTextBreak();

        $this->bold($s, 'PONUĐAČ:');
        $table = $this->table($s);
        $this->row($table, ['', 'Naziv, sjedište, adresa i ID broj ponuđača', 'Da li je ponuđač u sistemu PDV-a', 'Potpis ovlaštenog lica ponuđača'], true, [2200, 3800, 1700, 2000]);
        $identity = trim(implode("\n", array_filter([
            $c['name'],
            trim($c['postal_code'].' '.$c['city']),
            $c['address'],
            $c['id_number'] ? 'ID broj: '.$c['id_number'] : '',
        ])));
        $this->row($table, ['Ponuđač ili u slučaju grupe ponuđača ovlašteni predstavnik grupe ponuđača*', $identity ?: self::BLANK, $c['in_vat_system'] ? 'DA' : 'NE', ''], false, [2200, 3800, 1700, 2000]);
        foreach (range(1, 3) as $_) {
            $this->row($table, ['Član grupe ponuđača*', '', '', ''], false, [2200, 3800, 1700, 2000]);
        }
        $s->addText($this->x('* U slučaju da ponuđač nastupa samostalno popunjava samo prvi red tabele. Podugovarač se ne smatra članom grupe ponuđača.'), ['size' => 8, 'italic' => true]);
        $s->addTextBreak();

        $this->bold($s, 'KONTAKT OSOBA (za ovu ponudu)');
        $contact = $this->table($s);
        foreach ([
            'Ime i prezime' => $c['contact_name'] ?: $c['director_name'],
            'Adresa' => trim($c['address'].', '.trim($c['postal_code'].' '.$c['city']), ', '),
            'Telefon' => $c['contact_phone'] ?: $c['phone'],
            'Faks' => $c['fax'],
            'E-mail' => $c['contact_email'] ?: $c['email'],
        ] as $label => $value) {
            $this->row($contact, [$label, $value], false, [2600, 7100], [true, false]);
        }
        $s->addTextBreak();

        $this->title($s, 'IZJAVA PONUĐAČA', 12);
        $s->addText($this->x('U postupku javne nabavke, koji ste pokrenuli i koji je objavljen na Portalu javnih nabavki, broj obavještenja o nabavci '.(($t['notice_number'] ?? '') ?: self::BLANK).', od '.(self::date($t['notice_date'] ?? '') ?: self::BLANK).', dostavljamo ponudu i izjavljujemo sljedeće:'), [], ['alignment' => Jc::BOTH]);
        $this->numbered($s, 1, 'U skladu sa sadržajem i zahtjevima iz tenderske dokumentacije, ovom izjavom prihvatamo njene odredbe u cijelosti, bez ikakvih rezervi ili ograničenja.');
        $this->numbered($s, 2, 'Ovom ponudom odgovaramo zahtjevima iz tenderske dokumentacije za izvršenje predmeta nabavke u skladu sa uslovima utvrđenim u tenderskoj dokumentaciji, kriterijima i utvrđenim rokovima, bez ikakvih rezervi ili ograničenja.');
        $this->numbered($s, 3, 'Cijena naše ponude iznosi:');

        $priceTable = $this->table($s);
        $widths = [1400, 1700, 1500, 1700, 1500, 1900];
        $this->row($priceTable, ['LOT', 'Cijena bez PDV-a (KM)', 'Popust (KM)', 'Cijena bez PDV-a s popustom (KM)', 'Iznos PDV-a (KM)', 'Cijena s popustom i PDV-om (KM)'], true, $widths);
        $lots = $this->lotsForOffer($t, $pricing);
        foreach ($lots as $lot) {
            if ($lot['totals'] === null) {
                $this->row($priceTable, [$lot['label'], '', '', '', '', ''], false, $widths);
                continue;
            }
            $tt = $lot['totals'];
            $this->row($priceTable, [$lot['label'], OfferPricing::money($tt['net']), OfferPricing::money($tt['discount']), OfferPricing::money($tt['after_discount']), OfferPricing::money($tt['vat']), OfferPricing::money($tt['gross'])], false, $widths, [true, false, false, false, false, false], Jc::END);
        }
        $s->addText($this->x('* Ako ponuđač nije u sistemu PDV-a, na mjesto predviđeno za cijenu ponude sa PDV-om upisuje se isti iznos kao i cijena bez PDV-a, a iznos PDV-a ostavlja se prazan.'), ['size' => 8, 'italic' => true]);
        $s->addText($this->x('U prilogu se nalazi naš obrazac za cijenu ponude, popunjen u skladu sa zahtjevima iz tenderske dokumentacije. U slučaju razlika u cijenama iz ove izjave i obrasca za cijenu ponude, relevantna je cijena iz obrasca za cijenu ponude.'), [], ['alignment' => Jc::BOTH]);
        $days = (int) ($t['validity_days'] ?? 0) ?: 90;
        $this->numbered($s, 4, 'Ova ponuda važi '.$days.' ('.AmountInWords::words($days, ' ').') dana, računajući od isteka roka za dostavljanje ponuda.');
        $this->numbered($s, 5, 'Ovim putem izjavljujemo da (označiti jednu od opcija):');
        $s->addText($this->x('☐  nemamo namjeru vršiti podugovaranje u ovom postupku javne nabavke'), [], ['indentation' => ['left' => 500]]);
        $s->addText($this->x('☐  imamo namjeru vršiti podugovaranje u ovom postupku javne nabavke i to za sljedeće dijelove ugovora: '.str_repeat('_', 60)), [], ['indentation' => ['left' => 500]]);
        $this->numbered($s, 6, 'Ako naša ponuda bude najuspješnija u ovom postupku javne nabavke, obavezujemo se dostaviti dokaze o kvalificiranosti u pogledu lične sposobnosti, registracije, ekonomske i finansijske te tehničke i profesionalne sposobnosti, koji su traženi tenderskom dokumentacijom, u roku koji je utvrđen.');
        $s->addTextBreak();
        $this->line($s, 'Ime i prezime lica koje je ovlašteno da predstavlja ponuđača: ', $c['director_name'] ?: self::BLANK);
        $this->signature($s, $c);
    }

    private function statement45(Section $s, array $c, array $t): void
    {
        $this->title($s, 'IZJAVA');
        $this->centered($s, 'o ispunjenosti uslova iz člana 45. stav (1) tač. od a) do d) Zakona o javnim nabavkama ("Službeni glasnik BiH", br. 39/14, 59/22 i 50/24)', ['bold' => true]);
        $s->addTextBreak();
        $s->addText($this->x($this->declarant($c).' kao kandidat/ponuđač u postupku javne nabavke '.$this->procurement($t).', a u skladu sa članom 45. st. (1) i (4) Zakona o javnim nabavkama, pod punom materijalnom i krivičnom odgovornošću'), [], ['alignment' => Jc::BOTH]);
        $s->addTextBreak();
        $this->centered($s, 'IZJAVLJUJEM', ['bold' => true]);
        $s->addText($this->x('Kandidat/ponuđač '.($c['name'] ?: self::BLANK).' u navedenom postupku javne nabavke, kojeg predstavljam, nije:'), [], ['alignment' => Jc::BOTH]);
        foreach ([
            'a) u krivičnom postupku osuđen pravosnažnom presudom za krivična djela organizovanog kriminala, korupcije, prevare ili pranja novca, u skladu sa važećim propisima u Bosni i Hercegovini ili zemlji u kojoj je registrovan;',
            'b) pod stečajem niti je predmet stečajnog postupka, osim u slučaju postojanja važeće odluke o potvrdi stečajnog plana, niti je predmet postupka likvidacije, odnosno u postupku obustavljanja poslovne djelatnosti, u skladu sa važećim propisima u Bosni i Hercegovini ili zemlji u kojoj je registrovan;',
            'c) propustio ispuniti obaveze u vezi sa plaćanjem penzionog i invalidskog osiguranja i zdravstvenog osiguranja, u skladu sa važećim propisima u Bosni i Hercegovini ili zemlji u kojoj je registrovan;',
            'd) propustio ispuniti obaveze u vezi sa plaćanjem direktnih i indirektnih poreza, u skladu sa važećim propisima u Bosni i Hercegovini ili zemlji u kojoj je registrovan.',
        ] as $point) {
            $s->addText($this->x($point), [], ['alignment' => Jc::BOTH, 'indentation' => ['left' => 400]]);
        }
        $s->addTextBreak();
        foreach ([
            'Upoznat sam sa obavezom kandidata/ponuđača da u slučaju dodjele ugovora dostavi dokumente iz člana 45. stav (2) tač. od a) do d) Zakona o javnim nabavkama, na zahtjev ugovornog organa i u roku koji odredi ugovorni organ, u skladu sa članom 72. stav (3) tačka a) Zakona o javnim nabavkama.',
            'Nadalje izjavljujem da sam svjestan da krivotvorenje službene isprave, odnosno upotreba neistinite službene ili poslovne isprave, knjige ili spisa u službi ili poslovanju kao da su istiniti, predstavlja krivično djelo predviđeno krivičnim zakonima u Bosni i Hercegovini, te da davanje netačnih podataka u dokumentima kojima se dokazuje lična sposobnost iz člana 45. Zakona o javnim nabavkama predstavlja prekršaj za koji su predviđene novčane kazne od 1.000,00 KM do 10.000,00 KM za ponuđača (pravno lice) i od 200,00 KM do 2.000,00 KM za odgovorno lice ponuđača.',
            'Također izjavljujem da sam svjestan da ugovorni organ koji provodi navedeni postupak javne nabavke, u slučaju sumnje u tačnost podataka datih putem ove izjave, zadržava pravo provjere tačnosti iznesenih informacija kod nadležnih organa.',
        ] as $paragraph) {
            $s->addText($this->x($paragraph), [], ['alignment' => Jc::BOTH]);
        }
        $this->notarySignature($s, $c);
    }

    private function statement52(Section $s, array $c, array $t): void
    {
        $this->title($s, 'IZJAVA IZ ČLANA 52. ZAKONA O JAVNIM NABAVKAMA');
        $s->addTextBreak();
        $s->addText($this->x($this->declarant($c).' kao kandidat/ponuđač u postupku javne nabavke '.$this->procurement($t).', a u skladu sa članom 52. stav (10) Zakona o javnim nabavkama, pod punom materijalnom i krivičnom odgovornošću'), [], ['alignment' => Jc::BOTH]);
        $s->addTextBreak();
        $this->centered($s, 'IZJAVLJUJEM', ['bold' => true]);
        foreach ([
            'Nisam ponudio mito niti jednom licu uključenom u proces javne nabavke, u bilo kojoj fazi procesa javne nabavke.',
            'Nisam dao niti obećao dar ili neku drugu povlasticu službenom ili odgovornom licu u ugovornom organu, uključujući i strano službeno lice ili međunarodnog službenika, u cilju da u okviru svoje službene ovlasti izvrši radnju koju ne bi smio izvršiti ili da ne izvrši radnju koju bi morao izvršiti.',
            'Nisam dao niti obećao dar ili neku drugu povlasticu službenom ili odgovornom licu u ugovornom organu, uključujući i strano službeno lice ili međunarodnog službenika, u cilju da u okviru svoje službene ovlasti izvrši radnju koju bi morao izvršiti ili da ne izvrši radnju koju ne bi smio izvršiti.',
            'Nisam bio uključen u bilo kakve aktivnosti koje za cilj imaju korupciju u javnim nabavkama.',
            'Nisam učestvovao u bilo kakvoj radnji koja je za cilj imala korupciju u toku predmetnog postupka javne nabavke.',
        ] as $i => $text) {
            $this->numbered($s, $i + 1, $text);
        }
        $s->addText($this->x('Davanjem ove izjave svjestan sam krivične odgovornosti predviđene za krivična djela primanja i davanja mita i krivična djela protiv službene i druge odgovorne dužnosti utvrđene u krivičnim zakonima u Bosni i Hercegovini.'), [], ['alignment' => Jc::BOTH]);
        $this->notarySignature($s, $c);
    }

    private function statementStaff(Section $s, array $c, array $t): void
    {
        $this->title($s, 'IZJAVA O ZAPOSLENOM I ANGAŽOVANOM OSOBLJU');
        $this->centered($s, 'u skladu sa članom 51. Zakona o javnim nabavkama', ['bold' => true]);
        $s->addTextBreak();
        $s->addText($this->x($this->declarant($c).' kao kandidat/ponuđač u postupku javne nabavke '.$this->procurement($t).', pod punom materijalnom i krivičnom odgovornošću dajem sljedeću izjavu:'), [], ['alignment' => Jc::BOTH]);
        $s->addTextBreak();
        $count = $c['employees_count'] !== '' ? $c['employees_count'] : self::BLANK;
        $s->addText($this->x('Ponuđač '.($c['name'] ?: self::BLANK).' na dan davanja ove izjave ima ukupno '.$count.' zaposlenih radnika, od čega će na izvršenju predmetnog ugovora biti angažovano:'), [], ['alignment' => Jc::BOTH]);
        $table = $this->table($s);
        $widths = [700, 3300, 3000, 2700];
        $this->row($table, ['R. br.', 'Ime i prezime', 'Stručna sprema / zanimanje', 'Zaposlen / angažovan'], true, $widths);
        foreach (range(1, 8) as $i) {
            $this->row($table, [(string) $i, '', '', ''], false, $widths);
        }
        $s->addTextBreak();
        $s->addText($this->x('Izjavljujem da sam svjestan da davanje netačnih podataka u dokumentima kojima se dokazuje tehnička i profesionalna sposobnost iz članova od 48. do 51. Zakona o javnim nabavkama predstavlja prekršaj za koji su predviđene novčane kazne od 1.000,00 KM do 10.000,00 KM za ponuđača (pravno lice) i od 200,00 KM do 2.000,00 KM za odgovorno lice ponuđača.'), [], ['alignment' => Jc::BOTH]);
        $this->signature($s, $c);
    }

    private function confidential(Section $s, array $c): void
    {
        $this->title($s, 'OBRAZAC ZA DOSTAVU POVJERLJIVIH INFORMACIJA');
        $s->addTextBreak();
        $table = $this->table($s);
        $widths = [3400, 1800, 2400, 2100];
        $this->row($table, ['Informacija koja je povjerljiva', 'Brojevi stranica s tim informacijama u ponudi', 'Pravni osnov na osnovu kojeg je podatak povjerljiv', 'Vremenski period povjerljivosti'], true, $widths);
        foreach (range(1, 4) as $_) {
            $this->row($table, ['', '', '', ''], false, $widths);
        }
        $s->addTextBreak();
        $s->addText($this->x('Napomena: povjerljivim informacijama ne mogu se smatrati ukupne i pojedinačne cijene iskazane u ponudi, predmet nabavke odnosno ponuđena roba, usluga ili rad, te dokazi o ličnoj situaciji ponuđača (čl. 45 do 51 ZJN).'), ['size' => 9, 'italic' => true], ['alignment' => Jc::BOTH]);
        $this->signature($s, $c);
    }

    private function contents(Section $s, array $c, array $t): void
    {
        $this->title($s, 'SADRŽAJ PONUDE');
        $this->centered($s, $t['title'] ?: '', ['italic' => true]);
        $s->addTextBreak();
        $s->addText($this->x('Naša ponuda sadrži dokumente označene od 1 do '.max(1, count($t['documents'])).', i to:'));
        $table = $this->table($s);
        $widths = [800, 6900, 2000];
        $this->row($table, ['R. br.', 'Naziv dokumenta', 'Stranice'], true, $widths);
        $documents = $t['documents'] ?: array_fill(0, 12, '');
        foreach ($documents as $i => $name) {
            $this->row($table, [(string) ($i + 1), $name, ''], false, $widths);
        }
        $this->signature($s, $c);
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

    /* ---------------------------------------------------------------- pomoćne */

    private function lotsForOffer(array $t, ?array $pricing): array
    {
        $discount = (float) ($pricing['discount_percent'] ?? 0);
        $vatRate = (float) ($pricing['vat_rate'] ?? 17);
        $inVat = (bool) ($pricing['in_vat_system'] ?? true);
        $priced = [];
        foreach ($pricing['lots'] ?? [] as $lot) {
            $priced[$lot['lot']] = OfferPricing::totals($lot['net'], $discount, $vatRate, $inVat);
        }
        $out = [];
        $lots = $t['lots'] ?? [];
        if ($lots) {
            foreach ($lots as $lot) {
                $number = trim((string) ($lot['number'] ?? ''));
                $out[] = ['label' => 'LOT '.$number, 'totals' => $priced[$number] ?? null];
            }
        } elseif ($priced) {
            foreach ($priced as $number => $totals) {
                $out[] = ['label' => $number === '' ? 'Ukupno' : 'LOT '.$number, 'totals' => $totals];
            }
        } else {
            $out[] = ['label' => 'Ukupno', 'totals' => null];
        }

        return $out;
    }

    private function declarant(array $c): string
    {
        $place = trim($c['postal_code'].' '.$c['city']);

        return 'Ja, nižepotpisani '.($c['director_name'] ?: self::BLANK).' (ime i prezime), sa ličnom kartom broj '.($c['director_id_card'] ?: self::BLANK)
            .' izdatom od '.($c['director_id_issued_by'] ?: self::BLANK).', u svojstvu predstavnika privrednog društva '
            .($c['name'] ?: self::BLANK).' (položaj: '.($c['director_title'] ?: 'Direktor').'), ID broj '.($c['id_number'] ?: self::BLANK)
            .', čije se sjedište nalazi u '.($place ?: self::BLANK).', na adresi '.($c['address'] ?: self::BLANK).',';
    }

    private function procurement(array $t): string
    {
        $parts = ['"'.($t['title'] ?: self::BLANK).'"'];
        if ($t['number']) {
            $parts[] = 'broj '.$t['number'];
        }
        if ($t['authority']) {
            $parts[] = 'koji provodi ugovorni organ '.$t['authority'];
        }
        if (!empty($t['notice_number'])) {
            $parts[] = 'broj obavještenja na Portalu javnih nabavki '.$t['notice_number'];
        }

        return implode(', ', $parts);
    }

    private function title(Section $s, string $text, int $size = 14): void
    {
        $s->addText($this->x($text), ['bold' => true, 'size' => $size], ['alignment' => Jc::CENTER, 'spaceAfter' => 120]);
    }

    private function centered(Section $s, string $text, array $font = []): void
    {
        $s->addText($this->x($text), $font, ['alignment' => Jc::CENTER]);
    }

    private function bold(Section $s, string $text): void
    {
        $s->addText($this->x($text), ['bold' => true]);
    }

    private function line(Section $s, string $label, string $value): void
    {
        $run = $s->addTextRun();
        $run->addText($this->x($label), ['bold' => true]);
        $run->addText($this->x($value));
    }

    private function numbered(Section $s, int $n, string $text): void
    {
        $s->addText($this->x($n.'. '.$text), [], ['alignment' => Jc::BOTH, 'indentation' => ['left' => 300, 'hanging' => 300], 'spaceAfter' => 80]);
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

    private function notarySignature(Section $s, array $c): void
    {
        $this->signature($s, $c);
        $s->addTextBreak();
        $s->addText($this->x('Ovjera nadležnog organa (notar ili organ uprave):'), ['bold' => true, 'size' => 10]);
        $s->addText($this->x('Potpis i pečat nadležnog organa: _____________________________          M.P.'), ['size' => 10]);
    }

    /** "2026-11-16" -> "16.11.2026."; prazno za nepoznat datum. */
    public static function date(string $iso): string
    {
        return preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $iso, $m) ? "{$m[3]}.{$m[2]}.{$m[1]}." : '';
    }

    /** Escape za Word XML (PhpWord ne escapira automatski u svim verzijama). */
    private function x(string $text): string
    {
        return htmlspecialchars($text, ENT_QUOTES | ENT_XML1, 'UTF-8');
    }
}
