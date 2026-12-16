<?php

namespace App\Services\Offers;

use App\Services\TenderAi\TenderAnalysisSchema;

/**
 * Obrasci iz same tenderske dokumentacije: Claude ih jednom prepiše kao šablone (tekst i kolone kao u TD,
 * a mjesta za popunjavanje kao polja {{...}}), a aplikacija ih popunjava podacima firme, tendera i kalkulatora
 * pri svakom preuzimanju, bez novog AI zahtjeva.
 */
final class FormTemplates
{
    public const KEYS = ['ponuda', 'cijena', 'izjava-45', 'izjava-52', 'izjava-osoblje', 'povjerljive', 'sadrzaj', 'other'];

    public const BLOCKS = ['heading', 'paragraph', 'fields', 'table', 'price_table', 'checkboxes', 'signature', 'note'];

    public const PRICE_COLUMNS = ['code', 'description', 'unit', 'qty', 'unit_price', 'amount', 'other'];

    /** Polja koja aplikacija zna popuniti (naziv => opis za Claude). */
    public const PLACEHOLDERS = [
        'firma.naziv' => 'puni naziv ponuđača',
        'firma.adresa' => 'ulica i broj',
        'firma.mjesto' => 'poštanski broj i grad',
        'firma.sjediste' => 'sjedište: adresa, poštanski broj i grad',
        'firma.id_broj' => 'ID broj (IDB/JIB)',
        'firma.pdv_broj' => 'PDV broj',
        'firma.u_sistemu_pdv' => 'DA ili NE',
        'firma.registracija' => 'registracija (sud, broj rješenja)',
        'firma.djelatnost' => 'pretežna djelatnost',
        'firma.telefon' => 'telefon',
        'firma.faks' => 'faks',
        'firma.email' => 'e-mail',
        'firma.web' => 'web stranica',
        'firma.banka' => 'naziv banke',
        'firma.racun' => 'broj transakcijskog računa',
        'firma.ovlasteno_lice' => 'ime i prezime ovlaštenog lica (potpisnika)',
        'firma.funkcija' => 'funkcija ovlaštenog lica',
        'firma.lk_broj' => 'broj lične karte ovlaštenog lica',
        'firma.lk_izdata' => 'organ koji je izdao ličnu kartu',
        'firma.kontakt_osoba' => 'kontakt osoba za ponudu',
        'firma.kontakt_telefon' => 'telefon kontakt osobe',
        'firma.kontakt_email' => 'e-mail kontakt osobe',
        'firma.broj_zaposlenih' => 'ukupan broj zaposlenih',
        'tender.naziv' => 'naziv nabavke',
        'tender.broj' => 'broj postupka nabavke',
        'tender.ugovorni_organ' => 'naziv ugovornog organa',
        'tender.broj_obavjestenja' => 'broj obavještenja na Portalu javnih nabavki',
        'tender.datum_obavjestenja' => 'datum objave obavještenja',
        'tender.lot' => 'oznaka lota za koji je obrazac',
        'ponuda.cijena_bez_pdv' => 'ukupna cijena bez PDV-a (KM)',
        'ponuda.popust_procenat' => 'procenat popusta',
        'ponuda.popust' => 'iznos popusta (KM)',
        'ponuda.cijena_s_popustom' => 'cijena s popustom bez PDV-a (KM)',
        'ponuda.pdv' => 'iznos PDV-a (KM)',
        'ponuda.ukupno' => 'ukupna cijena s PDV-om (KM)',
        'ponuda.slovima' => 'ukupna cijena s PDV-om slovima',
        'ponuda.rok_vazenja' => 'rok važenja ponude u danima',
        'ponuda.rok_placanja' => 'rok plaćanja u danima',
        'mjesto' => 'mjesto potpisivanja (grad ponuđača)',
    ];

    public static function jsonSchema(): array
    {
        $string = ['type' => 'string'];
        $object = fn (array $properties) => ['type' => 'object', 'properties' => $properties, 'required' => array_keys($properties), 'additionalProperties' => false];
        $list = fn (array $item) => ['type' => 'array', 'items' => $item];

        return $object([
            'forms' => $list($object([
                'key' => ['type' => 'string', 'enum' => self::KEYS],
                'name' => $string,
                'source' => $string,
                'blocks' => $list($object([
                    'type' => ['type' => 'string', 'enum' => self::BLOCKS],
                    'text' => $string,
                    'rows' => $list($object(['label' => $string, 'value' => $string])),
                    'columns' => $list($string),
                    'cells' => $list($list($string)),
                    'items' => $list($string),
                    'price_columns' => $list(['type' => 'string', 'enum' => self::PRICE_COLUMNS]),
                ])),
            ])),
            'notes' => $string,
        ]);
    }

    public static function instruction(): string
    {
        $placeholders = implode("\n", array_map(fn ($k, $v) => "- {{{$k}}}: {$v}", array_keys(self::PLACEHOLDERS), self::PLACEHOLDERS));
        $schema = json_encode(self::jsonSchema(), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        return <<<PROMPT
Iz priložene tenderske dokumentacije izdvoji SVE obrasce koje ponuđač popunjava i prilaže uz ponudu (prilozi, aneksi, obrasci): obrazac za dostavljanje ponude, obrazac za cijenu ponude, izjave (čl. 45, čl. 52, o osoblju, o povjerljivosti i druge), sadržaj ponude i ostale obrasce. Ako izmjena TD zamjenjuje neki obrazac, uzmi izmijenjeni.

Za svaki obrazac:
- "key": vrsta obrasca: ponuda (obrazac za dostavljanje ponude), cijena (obrazac za cijenu), izjava-45, izjava-52, izjava-osoblje, povjerljive, sadrzaj; sve ostalo "other".
- "name": naziv obrasca kako piše u TD (npr. "Prilog 2 - Obrazac za cijenu ponude"); "source": dokument i stranica.
- "blocks": obrazac prepisan blok po blok, redom i TAČNIM tekstom iz TD (ne prepričavaj i ne skraćuj):
  heading = naslov; paragraph = pasus teksta; fields = parovi oznaka/vrijednost (npr. "Naziv ponuđača:" / "{{firma.naziv}}"); table = tabela s "columns" (zaglavlje) i "cells" (redovi); price_table = tabela stavki obrasca za cijenu; checkboxes = izbor opcija ("items"); signature = mjesto za potpis i pečat ("text" = oznake, npr. "M.P. Potpis ovlaštenog lica"); note = napomena ili fusnota.
- Na mjesta koja ponuđač popunjava stavi odgovarajuće polje iz liste ispod, tačno u obliku {{naziv}}. Ako nijedno polje ne odgovara, ostavi crtu "________". NE upisuj stvarne podatke firme ni iznose.
- Obrazac za cijenu: tabelu stavki opiši kao price_table: "columns" su nazivi kolona tačno kao u TD, a "price_columns" za svaku kolonu kaže šta sadrži (code = redni broj, description = opis, unit = jedinica mjere, qty = količina, unit_price = jedinična cijena, amount = ukupan iznos, other = ostalo). Stavke NE prepisuj: aplikacija ih ubacuje iz kalkulatora. Redove ispod tabele (ukupno, popust, PDV, ukupno s PDV-om, slovima) prepiši kao fields s odgovarajućim poljima. Ako je obrazac isti za sve lotove, izdvoji ga jednom i za lot koristi {{tender.lot}}.
- Za ostale tabele ("table") prepiši zaglavlje i redove; prazne ćelije koje ponuđač popunjava ostavi kao "".
- Polja koja ne koristi neki blok ostavi praznim ("" ili []).

Polja koja aplikacija popunjava:
{$placeholders}

U "notes" kratko navedi šta nije bilo moguće izdvojiti (npr. obrazac je samo slika, nečitak) ili "".

Format odgovora: vrati ISKLJUČIVO jedan validan JSON objekt, bez markdown ograda i bez teksta prije ili poslije, po ovoj JSON šemi (sva polja su obavezna, nema dodatnih polja):
<json_schema>
{$schema}
</json_schema>
PROMPT;
    }

    /** Svodi odgovor na šemu, odbacuje prazne obrasce i nepoznata polja pretvara u crtu za ručno popunjavanje. */
    public static function normalize(array $data): array
    {
        $out = TenderAnalysisSchema::conformTo($data, self::jsonSchema());
        $forms = [];
        $seen = [];
        foreach ($out['forms'] as $form) {
            $form['blocks'] = array_values(array_filter(array_map([self::class, 'cleanBlock'], $form['blocks'])));
            // Obrazac bez ičega za popuniti ili potpisati (npr. samo napomena o bankovnoj garanciji) se preskače.
            if ($form['blocks'] === [] || array_diff(array_column($form['blocks'], 'type'), ['note']) === []) {
                continue;
            }
            // Za standardne vrste zadržava se prvi obrazac (izmjena TD je već uzeta u obzir u ekstrakciji).
            if ($form['key'] !== 'other' && isset($seen[$form['key']])) {
                $form['key'] = 'other';
            }
            $seen[$form['key']] = true;
            $form['name'] = trim($form['name']) ?: 'Obrazac iz tenderske dokumentacije';
            $forms[] = $form;
        }

        return ['forms' => $forms, 'notes' => trim($out['notes'])];
    }

    private static function cleanBlock(array $block): ?array
    {
        $clean = fn (string $text) => self::sanitizePlaceholders($text);
        $block['text'] = $clean($block['text']);
        $block['rows'] = array_map(fn ($r) => ['label' => $clean($r['label']), 'value' => $clean($r['value'])], $block['rows']);
        $block['columns'] = array_map($clean, $block['columns']);
        $block['cells'] = array_map(fn ($row) => array_map($clean, $row), $block['cells']);
        $block['items'] = array_map($clean, $block['items']);
        if ($block['type'] === 'price_table') {
            $block['price_columns'] = array_slice(array_pad($block['price_columns'], count($block['columns']), 'other'), 0, count($block['columns']));
        }
        $empty = $block['text'] === '' && !$block['rows'] && !$block['columns'] && !$block['cells'] && !$block['items'];

        return $empty && $block['type'] !== 'signature' ? null : $block;
    }

    /** Nepoznata polja {{...}} postaju crta za ručno popunjavanje. */
    public static function sanitizePlaceholders(string $text): string
    {
        return preg_replace_callback('/\{\{\s*([a-z_.]+)\s*\}\}/u', fn ($m) => isset(self::PLACEHOLDERS[$m[1]]) ? '{{'.$m[1].'}}' : '________', trim($text)) ?? '';
    }

    /** Upisuje vrijednosti; polje bez vrijednosti ostaje crta za ručno popunjavanje. */
    public static function fill(string $text, array $values): string
    {
        return preg_replace_callback('/\{\{([a-z_.]+)\}\}/u', function ($m) use ($values) {
            $value = trim((string) ($values[$m[1]] ?? ''));

            return $value !== '' ? $value : '____________';
        }, $text) ?? $text;
    }

    /**
     * Vrijednosti polja iz podataka firme, tendera i (ako postoji) cijena.
     *
     * @param  array|null  $totals  OfferPricing::totals() za obrazac (cijeli tender ili jedan lot)
     */
    public static function values(array $company, array $tender, ?array $totals, ?array $pricing, string $lotLabel = ''): array
    {
        $c = $company;
        $place = trim(($c['postal_code'] ?? '').' '.($c['city'] ?? ''));
        $values = [
            'firma.naziv' => $c['name'] ?? '',
            'firma.adresa' => $c['address'] ?? '',
            'firma.mjesto' => $place,
            'firma.sjediste' => trim(($c['address'] ?? '').', '.$place, ', '),
            'firma.id_broj' => $c['id_number'] ?? '',
            'firma.pdv_broj' => $c['vat_number'] ?? '',
            'firma.u_sistemu_pdv' => !empty($c['in_vat_system']) ? 'DA' : 'NE',
            'firma.registracija' => $c['registration'] ?? '',
            'firma.djelatnost' => $c['activity'] ?? '',
            'firma.telefon' => $c['phone'] ?? '',
            'firma.faks' => $c['fax'] ?? '',
            'firma.email' => $c['email'] ?? '',
            'firma.web' => $c['website'] ?? '',
            'firma.banka' => $c['bank_name'] ?? '',
            'firma.racun' => $c['bank_account'] ?? '',
            'firma.ovlasteno_lice' => $c['director_name'] ?? '',
            'firma.funkcija' => $c['director_title'] ?? '',
            'firma.lk_broj' => $c['director_id_card'] ?? '',
            'firma.lk_izdata' => $c['director_id_issued_by'] ?? '',
            'firma.kontakt_osoba' => ($c['contact_name'] ?? '') ?: ($c['director_name'] ?? ''),
            'firma.kontakt_telefon' => ($c['contact_phone'] ?? '') ?: ($c['phone'] ?? ''),
            'firma.kontakt_email' => ($c['contact_email'] ?? '') ?: ($c['email'] ?? ''),
            'firma.broj_zaposlenih' => (string) ($c['employees_count'] ?? ''),
            'tender.naziv' => $tender['title'] ?? '',
            'tender.broj' => $tender['number'] ?? '',
            'tender.ugovorni_organ' => $tender['authority'] ?? '',
            'tender.broj_obavjestenja' => $tender['notice_number'] ?? '',
            'tender.datum_obavjestenja' => OfferDocuments::date($tender['notice_date'] ?? ''),
            'tender.lot' => $lotLabel,
            'ponuda.rok_vazenja' => !empty($tender['validity_days']) ? $tender['validity_days'].' dana' : '',
            'ponuda.rok_placanja' => !empty($pricing['payment_days']) ? $pricing['payment_days'].' dana' : '',
            'mjesto' => $c['city'] ?? '',
        ];
        if ($totals) {
            [$whole, $cents] = AmountInWords::split($totals['gross']);
            $values += [
                'ponuda.cijena_bez_pdv' => OfferPricing::money($totals['net']),
                'ponuda.popust_procenat' => number_format($totals['discount_percent'], 2, ',', '.').' %',
                'ponuda.popust' => OfferPricing::money($totals['discount']),
                'ponuda.cijena_s_popustom' => OfferPricing::money($totals['after_discount']),
                'ponuda.pdv' => !empty($c['in_vat_system']) ? OfferPricing::money($totals['vat']) : '',
                'ponuda.ukupno' => OfferPricing::money($totals['gross']),
                'ponuda.slovima' => AmountInWords::words($whole).' i '.str_pad((string) $cents, 2, '0', STR_PAD_LEFT).'/100 KM',
            ];
        }

        return $values;
    }
}
