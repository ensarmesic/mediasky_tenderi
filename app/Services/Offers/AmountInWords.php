<?php

namespace App\Services\Offers;

/**
 * Iznos slovima na bosanskom jeziku, kako se piše u obrascima za cijenu:
 * 59677.50 -> "pedesetdevethiljadašeststosedamdesetsedam" + "50/100".
 */
final class AmountInWords
{
    private const UNITS = ['', 'jedan', 'dva', 'tri', 'četiri', 'pet', 'šest', 'sedam', 'osam', 'devet'];
    private const UNITS_FEMININE = ['', 'jedna', 'dvije', 'tri', 'četiri', 'pet', 'šest', 'sedam', 'osam', 'devet'];
    private const TEENS = ['deset', 'jedanaest', 'dvanaest', 'trinaest', 'četrnaest', 'petnaest', 'šesnaest', 'sedamnaest', 'osamnaest', 'devetnaest'];
    private const TENS = ['', '', 'dvadeset', 'trideset', 'četrdeset', 'pedeset', 'šezdeset', 'sedamdeset', 'osamdeset', 'devedeset'];
    private const HUNDREDS = ['', 'sto', 'dvjesto', 'tristo', 'četiristo', 'petsto', 'šeststo', 'sedamsto', 'osamsto', 'devetsto'];

    /** "pedesetdevethiljadašeststosedamdesetsedam KM i 50/100" */
    public static function km(float $amount): string
    {
        [$whole, $cents] = self::split($amount);

        return self::words($whole).' KM i '.str_pad((string) $cents, 2, '0', STR_PAD_LEFT).'/100';
    }

    /** @return array{0:int,1:int} */
    public static function split(float $amount): array
    {
        $totalCents = (int) round(abs($amount) * 100);

        return [intdiv($totalCents, 100), $totalCents % 100];
    }

    public static function words(int $number, string $separator = ''): string
    {
        if ($number === 0) {
            return 'nula';
        }
        $parts = [];
        $billions = intdiv($number, 1_000_000_000);
        $millions = intdiv($number % 1_000_000_000, 1_000_000);
        $thousands = intdiv($number % 1_000_000, 1000);
        $rest = $number % 1000;

        if ($billions) {
            $parts[] = self::group($billions, false, $separator).$separator.self::plural($billions, 'milijarda', 'milijarde', 'milijardi');
        }
        if ($millions) {
            $parts[] = self::group($millions, false, $separator).$separator.self::plural($millions, 'milion', 'miliona', 'miliona');
        }
        if ($thousands) {
            $parts[] = $thousands === 1
                ? 'hiljadu'
                : self::group($thousands, true, $separator).$separator.self::plural($thousands, 'hiljada', 'hiljade', 'hiljada');
        }
        if ($rest) {
            $parts[] = self::group($rest, false, $separator);
        }

        return implode($separator, $parts);
    }

    private static function group(int $n, bool $feminine, string $separator): string
    {
        $units = $feminine ? self::UNITS_FEMININE : self::UNITS;
        $out = [];
        if ($n >= 100) {
            $out[] = self::HUNDREDS[intdiv($n, 100)];
            $n %= 100;
        }
        if ($n >= 20) {
            $out[] = self::TENS[intdiv($n, 10)];
            if ($n % 10) {
                $out[] = $units[$n % 10];
            }
        } elseif ($n >= 10) {
            $out[] = self::TEENS[$n - 10];
        } elseif ($n > 0) {
            $out[] = $units[$n];
        }

        return implode($separator, $out);
    }

    /** jedan / dva-četiri / pet i više; 11-14 uvijek množina */
    private static function plural(int $n, string $one, string $few, string $many): string
    {
        $mod100 = $n % 100;
        $mod10 = $n % 10;
        if ($mod100 >= 11 && $mod100 <= 14) {
            return $many;
        }
        if ($mod10 === 1) {
            return $one;
        }

        return ($mod10 >= 2 && $mod10 <= 4) ? $few : $many;
    }
}
