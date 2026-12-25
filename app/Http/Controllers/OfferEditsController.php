<?php

namespace App\Http\Controllers;

use App\Models\TenderAnalysis;
use App\Models\TenderDocument;
use App\Models\TenderFormEdit;
use App\Services\TenderAi\TenderAnalysisSchema;
use Illuminate\Http\Request;

/** Čuva ono što korisnik ručno upiše u priloge i na karticu "Obrasci za ponudu"; zajedničko je za sve korisnike. */
class OfferEditsController extends Controller
{
    private const MAX_FIELDS = 1000;

    public function index(int $id)
    {
        $edits = [];
        foreach (TenderFormEdit::where('analysis_id', TenderAnalysis::findOrFail($id)->id)->get() as $edit) {
            $edits[$edit->document_id][$edit->page] = $edit->data;
        }

        return response()->json(['edits' => array_map(fn ($pages) => (object) $pages, $edits) ?: (object) []]);
    }

    public function save(Request $request, int $id, int $documentId, int $page)
    {
        $document = TenderDocument::where('analysis_id', $id)->findOrFail($documentId);
        $data = $this->clean($request->all());
        if ($data === null || $page < 1 || $page > 5000) {
            return response()->json(['error' => 'invalid_edits', 'message' => 'Izmjene na stranici nisu ispravne.'], 422);
        }
        if (!$data['changed'] && !$data['deleted'] && !$data['added']) {
            TenderFormEdit::where(['document_id' => $document->id, 'page' => $page])->delete();
        } else {
            TenderFormEdit::updateOrCreate(
                ['document_id' => $document->id, 'page' => $page],
                ['analysis_id' => $id, 'data' => ['changed' => (object) $data['changed']] + $data, 'updated_by' => $request->attributes->get('user')?->id],
            );
        }

        return response()->json(['ok' => true]);
    }

    /** Kartica: prazno polje znači automatsku vrijednost (broj iz kalkulatora, današnji datum, rok iz podataka firme). */
    public function saveSettings(Request $request, int $id)
    {
        $analysis = TenderAnalysis::findOrFail($id);
        $percent = fn ($v) => is_scalar($v) && is_numeric($v) ? max(0, min(100, round((float) $v, 2))) : 0;
        $date = is_string($request->input('date')) ? $request->input('date') : '';
        $days = $request->input('payment_days');
        $lots = [];
        foreach (array_slice((array) $request->input('lot_discounts', []), 0, 200, true) as $lot => $value) {
            $lots[mb_substr((string) $lot, 0, 50)] = $percent($value);
        }
        $settings = array_filter([
            'number' => mb_substr(trim(is_string($request->input('number')) ? $request->input('number') : ''), 0, 60),
            'date' => TenderAnalysisSchema::isIsoDate($date) ? $date : '',
            'payment_days' => is_numeric($days) ? (string) max(0, min(365, (int) $days)) : '',
            'discount' => $percent($request->input('discount')),
            'lot_discounts' => array_filter($lots),
        ]);
        $analysis->forceFill(['offer_settings' => $settings ?: null])->save();

        return response()->json(['settings' => (object) $settings]);
    }

    /** @return array{changed: array, deleted: list<string>, added: list<array>}|null */
    private function clean(array $input): ?array
    {
        $changed = $input['changed'] ?? [];
        $deleted = $input['deleted'] ?? [];
        $added = $input['added'] ?? [];
        if (!is_array($changed) || !is_array($deleted) || !is_array($added) || count($changed) + count($deleted) + count($added) > self::MAX_FIELDS) {
            return null;
        }
        $key = fn ($k) => is_scalar($k) && preg_match('/^-?\d{1,5}:-?\d{1,5}(#\d{1,3})?$/', (string) $k);
        $field = function ($f): ?array {
            if (!is_array($f)) {
                return null;
            }
            $out = [];
            foreach (['x', 'y', 'size', 'dx', 'dy'] as $name) {
                if (isset($f[$name])) {
                    if (!is_numeric($f[$name]) || abs((float) $f[$name]) > 20000) {
                        return null;
                    }
                    $out[$name] = round((float) $f[$name], 2);
                }
            }
            foreach (['text', 'auto'] as $name) {
                // Prazan tekst Laravel pretvara u null; ovdje znači "korisnik je ispraznio polje".
                if (array_key_exists($name, $f)) {
                    if ($f[$name] !== null && !is_string($f[$name])) {
                        return null;
                    }
                    $out[$name] = mb_substr((string) $f[$name], 0, 1000);
                }
            }

            return isset($out['x'], $out['y'], $out['size']) ? $out : null;
        };
        $cleanChanged = [];
        foreach ($changed as $k => $f) {
            if (!$key($k) || !($cleanChanged[$k] = $field($f))) {
                return null;
            }
        }
        $cleanAdded = array_map($field, array_values($added));
        if (in_array(null, $cleanAdded, true) || array_filter($deleted, fn ($k) => !$key($k))) {
            return null;
        }

        return ['changed' => $cleanChanged, 'deleted' => array_values($deleted), 'added' => $cleanAdded];
    }
}
