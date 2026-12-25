<?php

namespace App\Services\Offers;

/**
 * Iz stanja tendera u kalkulatoru računa stavke i iznose za obrazac za cijenu ponude,
 * po lotovima ("Lot 1 – Kablovi" -> lot "1"), na isti način kao kalkulator.
 */
final class OfferPricing
{
    /**
     * @return array{lots: list<array{lot:string,label:string,rows:list<array>,net:float}>, net: float, vat_rate: float, name: string}
     */
    public static function fromTenderState(array $state): array
    {
        $rows = is_array($state['rows'] ?? null) ? $state['rows'] : [];
        $categories = array_values(array_filter(is_array($state['categories'] ?? null) ? $state['categories'] : [], 'is_string'));
        $discounts = is_array($state['categoryDiscounts'] ?? null) ? $state['categoryDiscounts'] : [];
        foreach ($rows as $row) {
            $category = self::category($row['category'] ?? '');
            if (!in_array($category, $categories, true)) {
                $categories[] = $category;
            }
        }

        $lots = [];
        foreach ($categories as $category) {
            $categoryRows = array_values(array_filter($rows, fn ($r) => self::category($r['category'] ?? '') === $category));
            if (!$categoryRows) {
                continue;
            }
            [$lot, $categoryTitle] = self::splitLot($category);
            $key = $lot === '' ? '_' : $lot;
            $lots[$key] ??= ['lot' => $lot, 'label' => $lot === '' ? '' : 'Lot '.$lot, 'sections' => [], 'net' => 0.0];

            $discount = max(0.0, min(100.0, self::num($discounts[$category] ?? 0)));
            $section = ['title' => $categoryTitle, 'rows' => [], 'net' => 0.0];
            foreach ($categoryRows as $row) {
                $qtyRaw = trim((string) ($row['qty'] ?? ''));
                $priceRaw = trim((string) ($row['price'] ?? ''));
                $priced = $qtyRaw !== '' || $priceRaw !== '';
                $qty = self::num($qtyRaw);
                $unitPrice = round(self::num($priceRaw) * (1 - $discount / 100), 2);
                $amount = $priced ? round($qty * $unitPrice, 2) : 0.0;
                $description = trim((string) ($row['description'] ?? ''));
                $extra = trim((string) ($row['description2'] ?? ''));
                $section['rows'][] = [
                    'code' => trim((string) ($row['itemCode'] ?? '')),
                    'description' => $extra !== '' ? $description."\n".$extra : $description,
                    'unit' => trim((string) ($row['unit'] ?? '')),
                    'qty' => $priced ? $qty : null,
                    'unit_price' => $priced ? $unitPrice : null,
                    'amount' => $priced ? $amount : null,
                ];
                $section['net'] += $amount;
            }
            $section['net'] = round($section['net'], 2);
            $lots[$key]['sections'][] = $section;
            $lots[$key]['net'] = round($lots[$key]['net'] + $section['net'], 2);
        }

        $lots = array_values($lots);

        return [
            'name' => trim((string) ($state['tenderName'] ?? '')),
            'vat_rate' => self::num($state['vatRate'] ?? 17),
            'lots' => $lots,
            'net' => round(array_sum(array_column($lots, 'net')), 2),
        ];
    }

    /** Ukupni iznosi uz popust (%) i PDV, kako se iskazuju u obrascu. */
    public static function totals(float $net, float $discountPercent, float $vatRate, bool $inVatSystem = true): array
    {
        $discountPercent = max(0.0, min(100.0, $discountPercent));
        $discount = round($net * $discountPercent / 100, 2);
        $afterDiscount = round($net - $discount, 2);
        $vat = $inVatSystem ? round($afterDiscount * $vatRate / 100, 2) : 0.0;

        return [
            'net' => round($net, 2),
            'discount_percent' => $discountPercent,
            'discount' => $discount,
            'after_discount' => $afterDiscount,
            'vat_rate' => $vatRate,
            'vat' => $vat,
            'gross' => round($afterDiscount + $vat, 2),
        ];
    }

    /**
     * Stavke lota za upis u tabelu obrasca za cijenu, redom iz kalkulatora. Stavka bez cijene ide s praznim
     * iznosima: "0,00" u obrascu bi značilo da se radi besplatno.
     *
     * @return list<array{category:string,description:string,unit:string,qty:?float,price:string,amount:string}>
     */
    public static function items(array $lot): array
    {
        $out = [];
        foreach ($lot['sections'] as $section) {
            foreach ($section['rows'] as $row) {
                $priced = ($row['unit_price'] ?? 0) > 0;
                $out[] = [
                    'category' => $section['title'],
                    'description' => $row['description'],
                    'unit' => $row['unit'],
                    'qty' => $row['qty'],
                    'price' => $priced ? self::money($row['unit_price']) : '',
                    'amount' => $priced ? self::money($row['amount']) : '',
                ];
            }
        }

        return $out;
    }

    public static function money(?float $value): string
    {
        return $value === null ? '' : number_format($value, 2, ',', '.');
    }

    public static function quantity(?float $value): string
    {
        if ($value === null) {
            return '';
        }
        $text = number_format($value, 3, ',', '.');

        return rtrim(rtrim($text, '0'), ',');
    }

    /** "Lot 2 – Toneri" -> ["2", "Toneri"]; bez lota -> ["", kategorija] */
    private static function splitLot(string $category): array
    {
        if (preg_match('/^Lot\s+([^\s–-]+)\s*[–-]\s*(.*)$/u', $category, $m)) {
            return [$m[1], trim($m[2]) !== '' ? trim($m[2]) : 'Stavke'];
        }

        return ['', $category];
    }

    private static function category(mixed $value): string
    {
        $text = trim((string) $value);

        return $text === '' ? 'Bez kategorije' : $text;
    }

    /** Isto pravilo kao toNum() u kalkulatoru. */
    public static function num(mixed $value): float
    {
        $raw = str_replace([' ', "\u{00A0}"], '', trim((string) $value));
        if ($raw === '') {
            return 0.0;
        }
        if (str_contains($raw, ',')) {
            $raw = str_replace(',', '.', str_replace('.', '', $raw));
        } elseif (substr_count($raw, '.') > 1) {
            $raw = str_replace('.', '', $raw);
        }

        return is_numeric($raw) ? (float) $raw : 0.0;
    }
}
