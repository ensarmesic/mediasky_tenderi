<?php

namespace App\Services\TenderAi;

/**
 * Ažuriranje postojeće analize nakon izmjene TD (ili "Ponovi analizu"). Claude dobija dosadašnju analizu s
 * oznakama stavki i vraća SAMO razlike; novu analizu sastavlja ovaj kod. Sve što Claude ne spomene ostaje
 * doslovno isto, a stavka se uklanja samo uz naveden razlog, pa se ništa ne može tiho izgubiti ni preimenovati.
 */
final class AnalysisRevision
{
    /** Odjeljak => [prefiks oznake, polje s nazivom]. */
    private const SECTIONS = [
        'deadlines' => ['T', 'label'],
        'requirements' => ['U', 'title'],
        'required_documents' => ['D', 'name'],
        'guarantees' => ['G', 'type'],
        'evaluation_criteria' => ['K', 'name'],
        'risks' => ['R', 'title'],
        'clarifications' => ['P', 'question'],
        'amendments' => ['A', 'change'],
    ];

    /** Promjena samo ovih polja nije promjena za korisnika. */
    private const MINOR_FIELDS = ['source', 'legal_basis'];

    private const MAX_ITEM_CHANGES = 60;

    /** Napomena uz staru stavku koju odgovor nije ni potvrdio ni uklonio. */
    private const UNCONFIRMED = 'Nije potvrđena u novom predmjeru: provjeriti u izmjeni TD.';

    /** @param  list<string>  $newDocuments  nazivi novih dokumenata izmjene; prazno = ponovljena analiza */
    public static function instruction(array $previous, array $newDocuments): string
    {
        $task = $newDocuments
            ? 'U dokumentaciju su dodati novi dokumenti izmjene: '.implode(', ', array_map(fn ($n) => '"'.$n.'"', $newDocuments)).'. Ažuriraj postojeću analizu prema njima.'
            : 'Nema novih dokumenata. Provjeri postojeću analizu prema dokumentaciji: ispravi pogrešno i dodaj ono što je propušteno.';
        $baseline = json_encode(self::baseline($previous), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $shape = json_encode([
            'overview' => ['<polje>' => '<nova vrijednost>'],
            'executive_summary' => '<novi sažetak>',
            'sections' => array_map(fn () => [
                'update' => [['id' => '<oznaka>', 'reason' => '<šta se promijenilo>', '<promijenjeno polje>' => '<nova vrijednost>']],
                'add' => [['<sva polja stavke iz šeme>' => '...', 'reason' => '<zašto je nova>']],
                'remove' => [['id' => '<oznaka>', 'reason' => '<zašto više ne važi, s izvorom>']],
            ], ['requirements' => 1]) + ['<ostali odjeljci>' => '...'],
            'items' => ['replaced' => true, 'list' => [['ref' => 'S1', 'item_code' => '<ako je drugačiji>', 'quantity' => '<ako je drugačija>'], ['lot' => '', 'category' => '...', 'item_code' => '...', 'description' => '...', 'unit' => '...', 'quantity' => '...', 'note' => '']], 'removed' => [['id' => '<oznaka>', 'reason' => '<zašto je nema u važećem predmjeru>']]],
            'notes' => ['add' => ['...'], 'remove' => ['N1']],
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $sections = implode(', ', array_keys(self::SECTIONS));

        return <<<PROMPT
OVO NIJE NOVA ANALIZA. {$task}

Dosadašnja analiza je ispod. Svaka stavka ima oznaku "id". Pravila iznad važe za sadržaj stavki koje mijenjaš ili dodaješ, ali vrati SAMO RAZLIKE. Aplikacija sve što ne navedeš ostavlja doslovno isto.

Pravila:
- Prođi dosadašnju analizu stavku po stavku i uporedi je s dokumentacijom.
- update: stavka i dalje važi, ali se neki podatak promijenio ili je bio pogrešan. Navedi "id", samo polja koja se mijenjaju i "reason". Ne mijenjaj stavku zbog stila ili drugačijeg izraza, i ne mijenjaj naziv ako je i dalje tačan.
- add: zahtjev, dokument, rok, rizik ili pitanje koje ne postoji ni u jednoj dosadašnjoj stavci. Navedi sva polja iz šeme i "reason". Ne dodaj istu stvar drugim riječima.
- remove: samo ako stavka po dokumentaciji više ne važi (izmjena je ukida, rizik ili pitanje je izmjenom riješeno). "reason" je obavezan. Nikad ne uklanjaj stavku zato što je slična drugoj ili da bi analiza bila kraća, i ne spajaj stavke.
- Odjeljci u "sections": {$sections}. Odjeljak bez razlika izostavi.
- risks i clarifications: ponovo uradi provjeru količina prema važećem predmjeru i prema pravilima iznad.
- overview: samo polja čija se vrijednost promijenila. executive_summary: uvijek cijeli novi sažetak.
- items: ako je predmjer (obrazac za cijenu) zamijenjen ili mijenjan, "replaced" je true, a "list" sadrži SVE stavke važećeg predmjera, redom kako su u njemu. Za stavku koja odgovara postojećoj navedi samo "ref" s njenom oznakom i polja koja su drugačija (item_code, quantity, unit...); opis ne ponavljaj ako je isti posao ili proizvod. Za novu stavku navedi sva polja, bez "ref". Svaku oznaku koristi najviše jednom. Svaku dosadašnju stavku koje u važećem predmjeru više nema navedi u "removed" s razlogom; svaka oznaka mora biti ili u "list" ili u "removed". Ako se predmjer nije mijenjao: "replaced" je false, a "list" i "removed" su [].

<dosadasnja_analiza>
{$baseline}
</dosadasnja_analiza>

Format odgovora: vrati ISKLJUČIVO jedan validan JSON objekt, bez markdown ograda i teksta prije ili poslije, ovog oblika (nazivi i dozvoljene vrijednosti polja stavki su kao u dosadašnjoj analizi):
{$shape}
PROMPT;
    }

    /** Dosadašnja analiza s oznakama; prazna polja se izostavljaju. */
    private static function baseline(array $previous): array
    {
        $filled = fn (array $item) => array_filter($item, fn ($v) => $v !== '' && $v !== []);
        $out = ['overview' => $previous['overview'], 'executive_summary' => $previous['executive_summary']];
        foreach (self::SECTIONS as $section => [$prefix]) {
            $out[$section] = array_map(fn ($item, $i) => ['id' => $prefix.($i + 1)] + $filled($item), $previous[$section], array_keys($previous[$section]));
        }
        $out['items'] = array_map(fn ($item, $i) => ['id' => 'S'.($i + 1)] + $filled($item), $previous['items'], array_keys($previous['items']));
        $out['notes'] = array_map(fn ($note, $i) => ['id' => 'N'.($i + 1), 'text' => $note], $previous['notes'], array_keys($previous['notes']));

        return $out;
    }

    /**
     * Sastavlja novu analizu od prethodne i razlika.
     *
     * @return array{content: array, changes: list<array>, map: array<string, array<int, int>>, updated: array<string, list<int>>}|null
     *               null kada odgovor nije u očekivanom obliku
     */
    public static function apply(array $previous, array $delta): ?array
    {
        if (!is_array($delta['sections'] ?? null) || !is_array($delta['items'] ?? null)) {
            return null;
        }
        $schema = TenderAnalysisSchema::jsonSchema()['properties'];
        $content = $previous;
        $changes = ['overview' => [], 'items' => []];
        $map = $updated = [];

        foreach ($previous['overview'] as $field => $before) {
            $after = $delta['overview'][$field] ?? null;
            if ($after === null || $after === '' || $after === $before) {
                continue;
            }
            $content['overview'][$field] = $after;
            if (is_string($before) && is_string($after) && isset(self::OVERVIEW_LABELS[$field])) {
                $changes['overview'][] = self::change('overview', self::OVERVIEW_LABELS[$field], $before, $after);
            }
        }
        if (trim((string) ($delta['executive_summary'] ?? '')) !== '') {
            $content['executive_summary'] = (string) $delta['executive_summary'];
        }

        foreach (self::SECTIONS as $section => [$prefix, $title]) {
            $part = is_array($delta['sections'][$section] ?? null) ? $delta['sections'][$section] : [];
            [$content[$section], $changes[$section], $map[$section], $updated[$section]]
                = self::applySection($section, $prefix, $title, $previous[$section], $part, $schema[$section]['items']['properties']);
        }
        [$content['items'], $changes['items']] = self::applyItems($previous['items'], $delta['items']);

        $removedNotes = self::strings($delta['notes']['remove'] ?? []);
        $notes = array_values(array_filter($previous['notes'], fn ($i) => !in_array('N'.($i + 1), $removedNotes, true), ARRAY_FILTER_USE_KEY));
        $content['notes'] = array_values(array_unique([...$notes, ...self::strings($delta['notes']['add'] ?? [])]));

        $ordered = [];
        foreach (['deadlines', 'amendments', 'items', 'required_documents', 'requirements', 'guarantees', 'evaluation_criteria', 'overview', 'risks'] as $key) {
            array_push($ordered, ...$changes[$key]);
        }

        return ['content' => TenderAnalysisSchema::normalize($content), 'changes' => $ordered, 'map' => $map, 'updated' => $updated];
    }

    /** @return array{0: list<array>, 1: list<array>, 2: array<int, int>, 3: list<int>} stavke, promjene, stari => novi indeks, izmijenjeni novi indeksi */
    private static function applySection(string $section, string $prefix, string $title, array $items, array $part, array $properties): array
    {
        $fields = array_keys($properties);
        $index = fn ($entry) => is_array($entry) && preg_match('/^'.$prefix.'(\d+)$/', trim((string) ($entry['id'] ?? '')), $m) && isset($items[$m[1] - 1]) ? $m[1] - 1 : null;
        $reason = fn (array $entry) => is_scalar($entry['reason'] ?? null) ? trim((string) $entry['reason']) : '';
        $byTitle = [];
        foreach ($items as $i => $item) {
            $byTitle[self::norm($item[$title])] = $i;
        }

        $updates = [];
        foreach (self::entries($part['update'] ?? []) as $entry) {
            if (($i = $index($entry)) !== null) {
                $updates[$i] = $entry;
            }
        }
        $additions = [];
        foreach (self::entries($part['add'] ?? []) as $entry) {
            $key = self::norm((string) ($entry[$title] ?? ''));
            if ($key === '') {
                continue;
            }
            // "Nova" stavka istog naziva je zapravo izmjena postojeće.
            if (isset($byTitle[$key])) {
                $updates[$byTitle[$key]] ??= $entry;
            } else {
                $additions[$key] = $entry;
            }
        }
        $removals = [];
        foreach (self::entries($part['remove'] ?? []) as $entry) {
            $i = $index($entry);
            if ($i !== null && !isset($updates[$i]) && $reason($entry) !== '' && $section !== 'amendments') {
                $removals[$i] = $reason($entry);
            }
        }

        $out = $changes = $map = $changed = [];
        foreach ($items as $i => $item) {
            if (isset($removals[$i])) {
                $changes[] = self::sectionChange($section, 'removed', $item, $item, $title, $removals[$i]);
                continue;
            }
            $new = $item;
            $important = false;
            foreach ($fields as $field) {
                $value = $updates[$i][$field] ?? null;
                if (is_scalar($value) && (!is_string($value) || trim($value) !== '') && (is_bool($item[$field]) ? (bool) $value !== $item[$field] : self::norm((string) $value) !== self::norm((string) $item[$field]))
                    && (!isset($properties[$field]['enum']) || in_array($value, $properties[$field]['enum'], true))) {
                    $new[$field] = $value;
                    $important = $important || !in_array($field, self::MINOR_FIELDS, true);
                }
            }
            $map[$i] = count($out);
            if ($important) {
                $changed[] = count($out);
                $change = self::sectionChange($section, 'changed', $item, $new, $title, $reason($updates[$i]));
                // Dopuna bez objašnjenja (npr. preciznija preporuka) se primijeni, ali ne zatrpava spisak promjena.
                $changes[] = $change && $change['before'].$change['after'] !== '' ? $change : null;
            }
            $out[] = $new;
        }
        foreach ($additions as $entry) {
            $new = array_merge(array_fill_keys($fields, ''), $section === 'requirements' ? ['mandatory' => true] : [], array_intersect_key($entry, array_flip($fields)));
            $changes[] = self::sectionChange($section, 'added', $new, $new, $title, $reason($entry));
            $out[] = $new;
        }

        return [$out, array_values(array_filter($changes)), $map, $changed];
    }

    /** @return array{0: list<array>, 1: list<array>} */
    private static function applyItems(array $items, array $delta): array
    {
        $list = self::entries($delta['list'] ?? []);
        if (!($delta['replaced'] ?? false) || !$list) {
            return [$items, []];
        }
        $fields = ['lot', 'category', 'item_code', 'description', 'unit', 'quantity', 'note'];
        $out = $used = $added = $quantities = [];
        $origin = []; // za svaki red u $out indeks stare stavke, ili null za novu
        foreach ($list as $entry) {
            $values = array_map(fn ($v) => trim((string) $v), array_filter(array_intersect_key($entry, array_flip($fields)), 'is_scalar'));
            $i = preg_match('/^S(\d+)$/', trim((string) ($entry['ref'] ?? '')), $m) ? $m[1] - 1 : null;
            if ($i !== null && isset($items[$i]) && !isset($used[$i])) {
                $used[$i] = true;
                $new = array_merge($items[$i], array_filter($values, fn ($v) => $v !== ''));
                $new['quantity'] = TenderAnalysisSchema::parseQuantity($new['quantity']) ?? $new['quantity'];
                if (self::quantityDiffers($items[$i], $new)) {
                    $quantities[] = self::change('item', self::itemTitle($new), trim($items[$i]['quantity'].' '.$items[$i]['unit']), trim($new['quantity'].' '.$new['unit']));
                }
                $out[] = $new;
                $origin[] = $i;
            } elseif (($values['description'] ?? '') !== '' || isset($items[$i])) {
                // Oznaka navedena drugi put: novi red s opisom stare stavke, da se ne izgubi.
                $new = array_merge(array_fill_keys($fields, ''), $items[$i] ?? [], array_filter($values, fn ($v) => $v !== ''));
                $new['quantity'] = TenderAnalysisSchema::parseQuantity($new['quantity']) ?? $new['quantity'];
                $added[$new['category']][] = $new;
                $out[] = $new;
                $origin[] = null;
            }
        }
        if (!$out) {
            return [$items, []];
        }

        // Stavka se uklanja samo uz razlog. Ona koju odgovor nije spomenuo ostaje na svom mjestu, uz napomenu.
        $reasons = [];
        foreach (self::entries($delta['removed'] ?? []) as $entry) {
            if (preg_match('/^S(\d+)$/', trim((string) ($entry['id'] ?? '')), $m) && is_scalar($entry['reason'] ?? null) && trim((string) $entry['reason']) !== '') {
                $reasons[$m[1] - 1] = trim((string) $entry['reason']);
            }
        }
        $missing = array_diff_key($items, $used);
        $removed = array_intersect_key($missing, $reasons);
        $unconfirmed = array_diff_key($missing, $reasons);
        foreach ($unconfirmed as $i => $item) {
            $item['note'] = trim($item['note'].' '.self::UNCONFIRMED);
            $previousKey = $i > 0 ? array_search($i - 1, $origin, true) : false;
            $at = $previousKey === false ? ($i === 0 ? 0 : count($out)) : $previousKey + 1;
            array_splice($out, $at, 0, [$item]);
            array_splice($origin, $at, 0, [$i]);
        }
        $newCount = array_sum(array_map('count', $added));
        $summary = 'Predmjer: '.count($items).' → '.count($out).' stavki'.($newCount ? ", {$newCount} novih" : '')
            .($removed ? ', '.count($removed).' uklonjenih' : '').($quantities ? ', '.count($quantities).' s promijenjenom količinom' : '')
            .($unconfirmed ? ', '.count($unconfirmed).' nepotvrđenih' : '');
        $changes = $newCount || $removed || $quantities || $unconfirmed ? [self::change('items', $summary, '', '')] : [];
        $details = array_values(array_map(fn ($item) => self::change('item', 'Provjeriti: '.self::itemTitle($item), '', 'Nije spomenuta u novom predmjeru, pa je ostavljena'), $unconfirmed));
        array_push($details, ...$quantities);
        foreach ($added as $category => $group) {
            // Cijelo novo poglavlje u jednom redu, pojedinačne nove stavke svaka za sebe.
            if (count($group) > 5) {
                $details[] = self::change('item', 'Novo u predmjeru: '.($category !== '' ? $category : 'bez kategorije'), '', count($group).' stavki');
                continue;
            }
            foreach ($group as $item) {
                $details[] = self::change('item', 'Nova stavka: '.self::itemTitle($item), '', trim($item['quantity'].' '.$item['unit']));
            }
        }
        foreach ($removed as $i => $item) {
            $details[] = self::change('item', 'Uklonjena stavka: '.self::itemTitle($item), trim($item['quantity'].' '.$item['unit']), $reasons[$i]);
        }
        array_push($changes, ...array_slice($details, 0, self::MAX_ITEM_CHANGES));
        if (count($details) > self::MAX_ITEM_CHANGES) {
            $changes[] = self::change('item', 'Još '.(count($details) - self::MAX_ITEM_CHANGES).' promjena u predmjeru', '', 'Vidi karticu Stavke');
        }

        return [$out, $changes];
    }

    /** "105" i "105.00" su ista količina, "Pauš." i "paušal" ista jedinica. */
    private static function quantityDiffers(array $old, array $new): bool
    {
        $unit = fn (string $u) => str_starts_with($u = self::norm($u), 'pau') ? 'pau' : rtrim(str_replace(["m'", 'm1'], 'm', $u), '.');
        $same = is_numeric($old['quantity']) && is_numeric($new['quantity'])
            ? abs((float) $old['quantity'] - (float) $new['quantity']) < 0.0001
            : self::norm($old['quantity']) === self::norm($new['quantity']);

        return !$same || $unit($old['unit']) !== $unit($new['unit']);
    }

    /**
     * Prenosi checklistu po stvarnoj vezi stare i nove stavke. Označena stavka koju je izmjena promijenila
     * vraća se na neoznačeno, uz napomenu, jer pripremljeni dokaz možda više ne odgovara.
     */
    public static function remapProgress(array $progress, array $map, array $updated): array
    {
        $out = [];
        foreach ($progress as $key => $entry) {
            [$section, $index] = array_pad(explode('.', (string) $key, 2), 2, '');
            $target = $map[$section][(int) $index] ?? null;
            if ($target === null) {
                continue;
            }
            if (!empty($entry['done']) && in_array($target, $updated[$section] ?? [], true)) {
                $entry['done'] = false;
                $entry['note'] = trim(($entry['note'] ?? '').' [Promijenjeno izmjenom TD: provjeriti ponovo]');
            }
            $out[$section.'.'.$target] = $entry;
        }

        return $out;
    }

    private const OVERVIEW_LABELS = [
        'title' => 'Naziv nabavke', 'estimated_value' => 'Procijenjena vrijednost', 'contract_duration' => 'Trajanje ugovora',
        'award_criterion' => 'Kriterij za dodjelu', 'e_auction' => 'E-aukcija', 'delivery_location' => 'Mjesto izvršenja',
    ];

    private static function sectionChange(string $section, string $action, array $old, array $new, string $title, string $reason): ?array
    {
        $name = $new[$title];
        $word = ['added' => 'dodan', 'removed' => 'uklonjen', 'changed' => 'promijenjen'][$action];
        switch ($section) {
            case 'deadlines':
                $when = fn (array $d) => trim((preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $d['date_iso'], $m) ? "{$m[3]}.{$m[2]}.{$m[1]}." : $d['date_iso']).' '.$d['time']);
                if ($action === 'added') {
                    return self::change('deadline_added', 'Novi rok: '.$name, '', $when($new) ?: $reason);
                }

                return $action === 'removed' ? self::change('deadline', 'Rok više ne važi: '.$name, $when($old), $reason)
                    : self::change('deadline', $name, $when($old) !== $when($new) ? $when($old) : '', $when($old) !== $when($new) ? $when($new) : $reason);
            case 'requirements':
                return self::change('requirement_'.$action, "Uslov {$word}: ".$name, '', $reason);
            case 'required_documents':
                return self::change('document_'.$action, "Dokument za ponudu {$word}: ".$name, '', $reason);
            case 'guarantees':
                return self::change('guarantee', ($action === 'added' ? 'Nova garancija: ' : '').$name.($action === 'removed' ? ' (više se ne traži)' : ''), '', $reason);
            case 'evaluation_criteria':
                return self::change('overview', "Kriterij {$word}: ".$name, '', $reason);
            case 'amendments':
                return $action === 'added' ? self::change('amendment', $new['document'] ?: 'Izmjena TD', '', $new['change']) : null;
            case 'risks':
                return self::change('risk', ['added' => 'Novi rizik: ', 'removed' => 'Riješen rizik: ', 'changed' => 'Promijenjen rizik: '][$action].$name, '', $action === 'added' ? '' : $reason);
            default:
                return null; // pitanja za ugovorni organ se vide na svojoj kartici
        }
    }

    private static function itemTitle(array $item): string
    {
        $description = preg_replace('/^\['.preg_quote($item['item_code'], '/').'\]\s*/u', '', $item['description']) ?? $item['description'];

        // Podstavke dijele opis roditelja, a razlikuju se na kraju (npr. dimenzija).
        return trim($item['item_code'].' '.(mb_strlen($description) > 100 ? mb_substr($description, 0, 55).'…'.mb_substr($description, -42) : $description));
    }

    private static function change(string $type, string $title, string $before, string $after): array
    {
        return compact('type', 'title', 'before', 'after');
    }

    /** @return list<array> */
    private static function entries(mixed $value): array
    {
        return is_array($value) ? array_values(array_filter($value, 'is_array')) : [];
    }

    /** @return list<string> */
    private static function strings(mixed $value): array
    {
        return is_array($value) ? array_values(array_filter(array_map(fn ($v) => is_scalar($v) ? trim((string) $v) : '', $value))) : [];
    }

    private static function norm(string $value): string
    {
        return trim(preg_replace('/\s+/u', ' ', mb_strtolower($value)) ?? '');
    }
}
