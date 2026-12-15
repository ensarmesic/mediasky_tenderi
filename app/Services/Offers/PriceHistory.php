<?php

namespace App\Services\Offers;

use Illuminate\Support\Facades\DB;

/**
 * Prijedlog jediničnih cijena iz ranijih kalkulacija (svi tenderi u kalkulatoru),
 * na osnovu sličnosti opisa stavke i jedinice mjere.
 */
final class PriceHistory
{
    public const MIN_SCORE = 0.5;

    private const STOPWORDS = [
        'i', 'u', 'na', 'za', 'sa', 'od', 'do', 'po', 'iz', 'se', 'je', 'sve', 'svim', 'te', 'ili', 'kao', 'koji', 'koja', 'koje',
        'nabavka', 'isporuka', 'dobava', 'doprema', 'ugradnja', 'izrada', 'obracun', 'stavkom', 'obuhvaceno', 'potrebnim', 'potrebne',
        'radove', 'radovi', 'materijal', 'materijala', 'cijenu', 'cijena', 'uracunato', 'komplet', 'kompletno', 'm1', 'm2', 'm3', 'kom',
    ];

    /** @var list<array{tokens: array<string,bool>, unit: string, price: float, description: string, tender: string, tender_id: string, updated_at: ?string}> */
    private array $catalog = [];

    public static function load(): self
    {
        $history = new self();
        foreach (DB::table('app_state')->pluck('payload') as $payload) {
            $bundle = json_decode((string) $payload, true) ?: [];
            foreach (($bundle['allTenders'] ?? []) as $tender) {
                $state = $tender['state'] ?? [];
                foreach (($state['rows'] ?? []) as $row) {
                    $price = OfferPricing::num($row['price'] ?? '');
                    $description = trim((string) ($row['description'] ?? ''));
                    if ($price <= 0 || $description === '') {
                        continue;
                    }
                    $tokens = self::tokens($description.' '.($row['description2'] ?? ''));
                    if (!$tokens) {
                        continue;
                    }
                    $history->catalog[] = [
                        'tokens' => $tokens,
                        'unit' => self::unit($row['unit'] ?? ''),
                        'price' => $price,
                        'description' => $description,
                        'tender' => trim((string) ($state['tenderName'] ?? $tender['label'] ?? '')),
                        'tender_id' => (string) ($tender['id'] ?? ''),
                        'updated_at' => $tender['updatedAt'] ?? null,
                    ];
                }
            }
        }

        return $history;
    }

    /**
     * @return array{price: float, min: float, max: float, count: int, description: string, unit_match: bool, tender: string, updated_at: ?string, score: float}|null
     */
    public function suggest(string $description, string $unit, string $excludeTenderId = ''): ?array
    {
        $tokens = self::tokens($description);
        if (!$tokens) {
            return null;
        }
        $unit = self::unit($unit);
        $matches = [];
        foreach ($this->catalog as $entry) {
            if ($excludeTenderId !== '' && $entry['tender_id'] === $excludeTenderId) {
                continue;
            }
            $common = count(array_intersect_key($tokens, $entry['tokens']));
            if ($common === 0) {
                continue;
            }
            // Dice koeficijent + bonus za istu jedinicu mjere
            $score = 2 * $common / (count($tokens) + count($entry['tokens']));
            $unitMatch = $unit !== '' && $unit === $entry['unit'];
            if ($unitMatch) {
                $score = min(1.0, $score + 0.1);
            } elseif ($unit !== '' && $entry['unit'] !== '') {
                $score -= 0.15;
            }
            if ($score >= self::MIN_SCORE) {
                $matches[] = $entry + ['score' => $score, 'unit_match' => $unitMatch];
            }
        }
        if (!$matches) {
            return null;
        }
        usort($matches, fn ($a, $b) => [$b['score'], $b['updated_at'] ?? ''] <=> [$a['score'], $a['updated_at'] ?? '']);
        $best = $matches[0];
        $similar = array_filter($matches, fn ($m) => $m['score'] >= $best['score'] - 0.1);
        $prices = array_column($similar, 'price');

        return [
            'price' => round($best['price'], 2),
            'min' => round(min($prices), 2),
            'max' => round(max($prices), 2),
            'count' => count($similar),
            'description' => $best['description'],
            'unit_match' => $best['unit_match'],
            'tender' => $best['tender'],
            'updated_at' => $best['updated_at'],
            'score' => round($best['score'], 2),
        ];
    }

    /** @return array<string,bool> */
    public static function tokens(string $text): array
    {
        $text = mb_strtolower($text, 'UTF-8');
        $text = strtr($text, ['č' => 'c', 'ć' => 'c', 'ž' => 'z', 'š' => 's', 'đ' => 'dj']);
        $text = preg_replace('/(\d),(\d)/', '$1.$2', $text) ?? $text;
        preg_match_all('/[a-z]+[0-9]*|[0-9]+(?:\.[0-9]+)?/u', $text, $m);
        $out = [];
        foreach ($m[0] as $token) {
            if (in_array($token, self::STOPWORDS, true)) {
                continue;
            }
            if (!ctype_digit(str_replace('.', '', $token)) && strlen($token) < 3) {
                continue;
            }
            $out[$token] = true;
        }

        return $out;
    }

    private static function unit(mixed $unit): string
    {
        $u = mb_strtolower(trim((string) $unit), 'UTF-8');
        $u = str_replace(['²', '³', "'", '’', '.', ' '], ['2', '3', '', '', '', ''], $u);

        return match ($u) {
            'm', 'm1', 'ml' => 'm1',
            'kom', 'komad', 'kompl', 'komplet', 'set' => 'kom',
            'paus', 'pausal', 'paušal', 'pauš' => 'paus',
            default => $u,
        };
    }
}
