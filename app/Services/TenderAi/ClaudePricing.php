<?php

namespace App\Services\TenderAi;

/**
 * Procjena cijene jednog Claude zahtjeva u USD iz stvarne potrošnje tokena.
 * Cijene su standardne cijene Claude API-ja po milion tokena (decembar 2026).
 * Ako se cjenovnik promijeni, dovoljno je ažurirati tabelu ispod.
 */
final class ClaudePricing
{
    /** model => [ulaz, izlaz, keš-čitanje] u USD po milion tokena */
    private const RATES = [
        'claude-haiku-5-5' => [0.10, 0.50, 0.01],
        'claude-sonnet-5-6' => [2.00, 10.00, 0.10],
        'claude-sonnet-5-5' => [2.00, 10.00, 0.10],
        'claude-sonnet-5' => [2.00, 10.00, 0.20],
        'claude-opus-5-6' => [4.00, 20.00, 0.20],
        'claude-opus-5-5' => [4.00, 20.00, 0.20],
        'claude-opus-5' => [5.00, 25.00, 0.50],
        'claude-fable-5-2' => [8.00, 40.00, 0.20],
    ];

    /** Haiku 5.5 ima viši cjenovnik za promptove duže od 100K tokena. */
    private const HAIKU_LONG = [0.50, 2.50, 0.05];

    private const HAIKU_LONG_THRESHOLD = 100_000;

    /** Upis u keš (5 minuta) košta 1,25x cijene ulaza. */
    private const CACHE_WRITE_MULTIPLIER = 1.25;

    public static function cost(string $model, int $input, int $output, int $cacheRead = 0, int $cacheWrite = 0): float
    {
        $rates = self::rates($model);
        if ($model === 'claude-haiku-5-5' && ($input + $cacheRead + $cacheWrite) > self::HAIKU_LONG_THRESHOLD) {
            $rates = self::HAIKU_LONG;
        }
        [$in, $out, $read] = $rates;

        $usd = ($input * $in
            + $cacheWrite * $in * self::CACHE_WRITE_MULTIPLIER
            + $cacheRead * $read
            + $output * $out) / 1_000_000;

        return round($usd, 4);
    }

    private static function rates(string $model): array
    {
        if (isset(self::RATES[$model])) {
            return self::RATES[$model];
        }
        // Nepoznat ili datirani naziv: najbliži poznati model po prefiksu, inače Opus (gornja granica).
        foreach (self::RATES as $known => $rates) {
            if (str_starts_with($model, $known)) {
                return $rates;
            }
        }

        return self::RATES['claude-opus-5-5'];
    }
}
