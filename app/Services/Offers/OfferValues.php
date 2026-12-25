<?php

namespace App\Services\Offers;

/**
 * Vrijednosti koje se upisuju u originalne PDF priloge tenderske dokumentacije: podaci firme, tendera
 * i iznosi iz kalkulatora (ključevi kao "firma.naziv", "ponuda.ukupno"); koristi ih public/js/pdf-fill.js.
 */
final class OfferValues
{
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
            'tender.datum_obavjestenja' => self::date($tender['notice_date'] ?? ''),
            'tender.lot' => $lotLabel,
            'ponuda.rok_vazenja' => !empty($tender['validity_days']) ? (string) (int) $tender['validity_days'] : '',
            'ponuda.rok_vazenja_slovima' => !empty($tender['validity_days']) ? AmountInWords::words((int) $tender['validity_days'], ' ') : '',
            'ponuda.vazi_do' => self::validUntil($tender),
            'ponuda.rok_placanja' => !empty($pricing['payment_days']) ? (string) (int) $pricing['payment_days'] : '',
            'ponuda.rok_placanja_slovima' => !empty($pricing['payment_days']) ? AmountInWords::words((int) $pricing['payment_days'], ' ') : '',
            'mjesto' => $c['city'] ?? '',
            'ponuda.broj' => ($pricing['lot_offer_number'] ?? '') ?: ($tender['offer_number'] ?? ''),
            'ponuda.datum' => self::date($tender['offer_date'] ?? ''),
        ];
        if ($totals) {
            $words = function (float $amount): string {
                [$whole, $cents] = AmountInWords::split($amount);

                return AmountInWords::words($whole).' i '.str_pad((string) $cents, 2, '0', STR_PAD_LEFT).'/100 KM';
            };
            $values += [
                'ponuda.cijena_bez_pdv' => OfferPricing::money($totals['net']),
                'ponuda.popust_procenat' => number_format($totals['discount_percent'], 2, ',', '.').' %',
                'ponuda.popust' => OfferPricing::money($totals['discount']),
                'ponuda.cijena_s_popustom' => OfferPricing::money($totals['after_discount']),
                'ponuda.pdv' => !empty($c['in_vat_system']) ? OfferPricing::money($totals['vat']) : '',
                'ponuda.ukupno' => OfferPricing::money($totals['gross']),
                'ponuda.slovima' => $words($totals['gross']),
                'ponuda.slovima_bez_pdv' => $words($totals['after_discount']),
            ];
        }

        return $values;
    }

    /** Ponuda važi do: rok za prijem ponuda + rok važenja (dana). */
    private static function validUntil(array $tender): string
    {
        $deadline = (string) ($tender['submission_date'] ?? '');
        $days = (int) ($tender['validity_days'] ?? 0);
        if ($days <= 0 || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $deadline)) {
            return '';
        }

        return self::date((new \DateTimeImmutable($deadline))->modify("+{$days} days")->format('Y-m-d'));
    }

    /** "2026-11-16" -> "16.11.2026."; prazno za nepoznat datum. */
    public static function date(string $iso): string
    {
        return preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $iso, $m) ? "{$m[3]}.{$m[2]}.{$m[1]}." : '';
    }
}
