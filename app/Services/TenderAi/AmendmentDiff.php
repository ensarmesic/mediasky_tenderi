<?php

namespace App\Services\TenderAi;

/**
 * Poređenje analize prije i poslije izmjene tenderske dokumentacije: šta se promijenilo (rokovi, uslovi,
 * dokumenti, garancije, predmjer, osnovni podaci) i prenos označenih stavki checkliste na novi rezultat.
 */
final class AmendmentDiff
{
    private const MAX_ITEM_CHANGES = 15;

    /**
     * @return list<array{type: string, title: string, before: string, after: string}>
     */
    public static function compare(array $old, array $new): array
    {
        $old = TenderAnalysisSchema::normalize($old);
        $new = TenderAnalysisSchema::normalize($new);
        $changes = [];

        // Osnovni podaci
        foreach (['title' => 'Naziv nabavke', 'estimated_value' => 'Procijenjena vrijednost', 'contract_duration' => 'Trajanje ugovora', 'award_criterion' => 'Kriterij za dodjelu', 'e_auction' => 'E-aukcija'] as $key => $label) {
            $before = trim($old['overview'][$key]);
            $after = trim($new['overview'][$key]);
            if ($before !== '' && $after !== '' && self::norm($before) !== self::norm($after)) {
                $changes[] = self::change('overview', $label, $before, $after);
            }
        }

        // Rokovi: po vrsti i nazivu
        $oldDeadlines = self::keyed($old['deadlines'], fn ($d) => $d['kind'] === 'other' ? 'other:'.self::norm($d['label']) : $d['kind'].':'.self::norm($d['label']));
        $newDeadlines = self::keyed($new['deadlines'], fn ($d) => $d['kind'] === 'other' ? 'other:'.self::norm($d['label']) : $d['kind'].':'.self::norm($d['label']));
        $oldByKind = self::keyed($old['deadlines'], fn ($d) => $d['kind'] === 'other' ? null : $d['kind']);
        foreach ($newDeadlines as $key => $deadline) {
            $previous = $oldDeadlines[$key] ?? ($deadline['kind'] !== 'other' ? ($oldByKind[$deadline['kind']] ?? null) : null);
            $after = self::when($deadline);
            if ($previous === null) {
                if ($after !== '') {
                    $changes[] = self::change('deadline_added', 'Novi rok: '.$deadline['label'], '', $after);
                }
                continue;
            }
            $before = self::when($previous);
            if ($before !== $after && $after !== '') {
                $changes[] = self::change('deadline', $deadline['label'] ?: $previous['label'], $before, $after);
            }
        }

        // Uslovi i dokumenti
        foreach ([
            ['requirements', 'title', 'requirement', 'Uslov'],
            ['required_documents', 'name', 'document', 'Dokument za ponudu'],
        ] as [$section, $field, $type, $label]) {
            $before = self::keyed($old[$section], fn ($x) => self::norm($x[$field]));
            $after = self::keyed($new[$section], fn ($x) => self::norm($x[$field]));
            foreach (array_diff_key($after, $before) as $item) {
                $changes[] = self::change($type.'_added', "{$label} dodan: ".$item[$field], '', '');
            }
            foreach (array_diff_key($before, $after) as $item) {
                $changes[] = self::change($type.'_removed', "{$label} uklonjen: ".$item[$field], '', '');
            }
        }

        // Garancije
        $before = self::keyed($old['guarantees'], fn ($g) => self::norm($g['type']));
        foreach (self::keyed($new['guarantees'], fn ($g) => self::norm($g['type'])) as $key => $guarantee) {
            $previous = $before[$key] ?? null;
            if ($previous === null) {
                $changes[] = self::change('guarantee', 'Nova garancija: '.$guarantee['type'], '', trim($guarantee['amount'].' · '.$guarantee['validity'], ' ·'));
            } elseif (self::norm($previous['amount'].$previous['validity']) !== self::norm($guarantee['amount'].$guarantee['validity'])) {
                $changes[] = self::change('guarantee', $guarantee['type'], trim($previous['amount'].' · '.$previous['validity'], ' ·'), trim($guarantee['amount'].' · '.$guarantee['validity'], ' ·'));
            }
        }

        // Predmjer
        $key = fn ($i) => trim($i['lot']).'|'.trim($i['item_code']).'|'.mb_substr(self::norm($i['description']), 0, 60);
        $oldItems = self::keyed($old['items'], $key);
        $newItems = self::keyed($new['items'], $key);
        $added = count(array_diff_key($newItems, $oldItems));
        $removed = count(array_diff_key($oldItems, $newItems));
        $itemChanges = [];
        foreach (array_intersect_key($newItems, $oldItems) as $k => $item) {
            $previous = $oldItems[$k];
            if ($previous['quantity'] !== $item['quantity'] || self::norm($previous['unit']) !== self::norm($item['unit'])) {
                $itemChanges[] = self::change('item', 'Stavka '.trim(($item['item_code'] ? $item['item_code'].' ' : '').mb_substr($item['description'], 0, 70)),
                    trim($previous['quantity'].' '.$previous['unit']), trim($item['quantity'].' '.$item['unit']));
            }
        }
        if ($added || $removed || $itemChanges) {
            $changes[] = self::change('items', 'Predmjer: '.count($old['items']).' → '.count($new['items']).' stavki'
                .($added ? ", {$added} novih" : '').($removed ? ", {$removed} uklonjenih" : '').($itemChanges ? ', '.count($itemChanges).' s promijenjenom količinom' : ''), '', '');
            array_push($changes, ...array_slice($itemChanges, 0, self::MAX_ITEM_CHANGES));
        }

        // Opis izmjena kako ga navodi sama dokumentacija
        $knownAmendments = array_map(fn ($a) => self::norm($a['change']), $old['amendments']);
        foreach ($new['amendments'] as $amendment) {
            if ($amendment['change'] !== '' && !in_array(self::norm($amendment['change']), $knownAmendments, true)) {
                $changes[] = self::change('amendment', trim(($amendment['document'] ?: 'Izmjena TD').($amendment['date_iso'] ? ' ('.self::date($amendment['date_iso']).')' : '')), '', $amendment['change']);
            }
        }

        return $changes;
    }

    /**
     * Prenosi označene stavke checkliste (urađeno, bilješka, zaduženje) sa starog na novi rezultat po nazivu stavke,
     * jer se redni brojevi stavki nakon izmjene mogu pomjeriti.
     */
    public static function remapProgress(array $progress, array $old, array $new): array
    {
        $fields = ['requirements' => 'title', 'required_documents' => 'name', 'risks' => 'title', 'clarifications' => 'question'];
        $out = [];
        foreach ($progress as $key => $entry) {
            [$section, $index] = array_pad(explode('.', (string) $key, 2), 2, null);
            if (!isset($fields[$section]) || !isset($old[$section][(int) $index])) {
                continue;
            }
            $title = self::norm((string) ($old[$section][(int) $index][$fields[$section]] ?? ''));
            if ($title === '') {
                continue;
            }
            foreach ($new[$section] ?? [] as $newIndex => $item) {
                $newKey = $section.'.'.$newIndex;
                if (!isset($out[$newKey]) && self::norm((string) ($item[$fields[$section]] ?? '')) === $title) {
                    $out[$newKey] = $entry;
                    break;
                }
            }
        }

        return $out;
    }

    private static function change(string $type, string $title, string $before, string $after): array
    {
        return compact('type', 'title', 'before', 'after');
    }

    private static function keyed(array $items, callable $key): array
    {
        $out = [];
        foreach ($items as $item) {
            $k = $key($item);
            if ($k !== null && $k !== '' && !isset($out[$k])) {
                $out[$k] = $item;
            }
        }

        return $out;
    }

    private static function when(array $deadline): string
    {
        return trim(self::date($deadline['date_iso']).' '.$deadline['time']);
    }

    private static function date(string $iso): string
    {
        return preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $iso, $m) ? "{$m[3]}.{$m[2]}.{$m[1]}." : $iso;
    }

    private static function norm(string $value): string
    {
        return trim(preg_replace('/\s+/u', ' ', mb_strtolower($value)) ?? '');
    }
}
