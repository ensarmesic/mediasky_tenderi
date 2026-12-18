<?php

namespace App\Http\Controllers;

use App\Models\CalculatorTender;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/**
 * Zajednički tenderi u kalkulatoru. Izmjena se prima samo na zadnju verziju; ako je neko u međuvremenu
 * sačuvao svoju, vraća se 409 sa novim sadržajem, a preglednik spoji obje izmjene po poljima i pošalje ponovo.
 */
class CalculatorTenderController extends Controller
{
    private const MAX_BYTES = 8 * 1024 * 1024;
    private const MAX_ROWS = 10000;
    private const PRESENCE_SECONDS = 15;

    private function user(Request $request): User
    {
        return $request->attributes->get('user');
    }

    public function index(Request $request)
    {
        return response()->json(['stamp' => $this->stamp(), 'tenders' => $this->summaries($request)]);
    }

    public function show(Request $request, string $uid)
    {
        return response()->json($this->full($request, CalculatorTender::where('uid', $uid)->firstOrFail()));
    }

    /** Novosti za otvoreni kalkulator: izmijenjen spisak, novi sadržaj otvorenog tendera i ko je još na njemu. */
    public function sync(Request $request)
    {
        $user = $this->user($request);
        $uid = is_string($request->query('active')) ? $request->query('active') : '';
        $out = ['stamp' => $this->stamp()];
        if ($request->query('stamp') !== $out['stamp']) {
            $out['tenders'] = $this->summaries($request);
        }

        Cache::put($this->presenceKey($user->id), $uid, self::PRESENCE_SECONDS);
        $out['present'] = [];
        if ($uid !== '') {
            $others = User::where('is_active', true)->where('id', '!=', $user->id)->get();
            foreach ($others as $other) {
                if (Cache::get($this->presenceKey($other->id)) === $uid) {
                    $out['present'][] = $other->displayName();
                }
            }
            $version = (int) $request->query('version', 0);
            $current = $version > 0 ? CalculatorTender::where('uid', $uid)->first(['id', 'version']) : null;
            $out['deleted'] = $version > 0 && !$current;
            if ($current && $current->version !== $version) {
                $out['active'] = $this->full($request, CalculatorTender::findOrFail($current->id));
            }
        }

        return response()->json($out);
    }

    public function store(Request $request)
    {
        $tender = $this->tenderFrom($request);
        $uid = (string) ($tender->id ?? '');
        if (!preg_match('/^[A-Za-z0-9_-]{1,80}$/', $uid)) {
            return $this->invalid('Neispravna oznaka tendera.');
        }
        // Ponovljen zahtjev (npr. nakon prekida veze) ne smije napraviti duplikat.
        if ($existing = CalculatorTender::withTrashed()->where('uid', $uid)->first()) {
            return $existing->trashed() ? $this->deleted() : response()->json($this->full($request, $existing), 409);
        }
        $userId = $this->user($request)->id;
        $created = CalculatorTender::create(CalculatorTender::columns($tender) + ['uid' => $uid, 'version' => 1, 'created_by' => $userId, 'updated_by' => $userId]);

        return response()->json(['meta' => $created->summary($this->user($request))], 201);
    }

    public function update(Request $request, string $uid)
    {
        $tender = $this->tenderFrom($request);
        $version = (int) (json_decode($request->getContent())->version ?? 0);

        return DB::transaction(function () use ($request, $uid, $tender, $version) {
            $current = CalculatorTender::where('uid', $uid)->lockForUpdate()->first();
            if (!$current) {
                return $this->deleted();
            }
            if ($current->version !== $version) {
                return response()->json($this->full($request, $current), 409);
            }
            $columns = CalculatorTender::columns($tender);
            $current->keepHistory($columns['rows_count']);
            $current->forceFill($columns + ['version' => $version + 1, 'updated_by' => $this->user($request)->id])->save();

            return response()->json(['meta' => $current->fresh(['creator', 'editor'])->summary($this->user($request))]);
        });
    }

    public function destroy(Request $request, string $uid)
    {
        $tender = CalculatorTender::where('uid', $uid)->firstOrFail();
        if (!$tender->canDelete($this->user($request))) {
            return response()->json(['error' => 'forbidden', 'message' => 'Tender može obrisati samo korisnik koji ga je napravio ili administrator.'], 403);
        }
        $tender->delete();

        return response()->json(['ok' => true]);
    }

    private function full(Request $request, CalculatorTender $tender): array
    {
        return ['meta' => $tender->summary($this->user($request)), 'tender' => $tender->content()];
    }

    private function summaries(Request $request): array
    {
        $columns = ['id', 'uid', 'name', 'offer_number', 'analysis_id', 'lot', 'rows_count', 'net', 'version', 'created_by', 'updated_by', 'updated_at'];

        return CalculatorTender::with(['creator', 'editor'])->orderByDesc('id')->get($columns)
            ->map(fn (CalculatorTender $t) => $t->summary($this->user($request)))->all();
    }

    /** Mijenja se sa svakom izmjenom, novim ili obrisanim tenderom. */
    private function stamp(): string
    {
        $row = CalculatorTender::query()->toBase()->selectRaw('COUNT(*) as total, COALESCE(SUM(version), 0) as versions, COALESCE(MAX(id), 0) as last')->first();

        return $row->total.'-'.$row->versions.'-'.$row->last;
    }

    private function presenceKey(int $userId): string
    {
        return 'calculator-present:'.$userId;
    }

    /** Tijelo se čita izvorno: Laravel bi inače prazna polja pretvorio u null. */
    private function tenderFrom(Request $request): object
    {
        $raw = $request->getContent();
        if (strlen($raw) > self::MAX_BYTES) {
            abort(response()->json(['error' => 'too_large', 'message' => 'Tender je prevelik za čuvanje.'], 413));
        }
        $tender = json_decode($raw)->tender ?? null;
        $state = is_object($tender) ? ($tender->state ?? null) : null;
        $rows = is_object($state) ? ($state->rows ?? null) : null;
        $scalar = fn ($value) => $value === null || is_scalar($value);
        $valid = is_array($rows) && count($rows) <= self::MAX_ROWS
            && $scalar($tender->id ?? null) && $scalar($tender->label ?? null) && $scalar($tender->lot ?? null) && $scalar($tender->analysisId ?? null)
            && $scalar($state->tenderName ?? null) && $scalar($state->offerNumber ?? null) && $scalar($state->vatRate ?? null);
        foreach ($valid ? $rows : [] as $row) {
            foreach (['category', 'itemCode', 'description', 'description2', 'unit', 'qty', 'price'] as $field) {
                if (!is_object($row) || !$scalar($row->$field ?? null)) {
                    $valid = false;
                    break 2;
                }
            }
        }
        if (!$valid) {
            abort($this->invalid('Podaci tendera nisu u ispravnom obliku.'));
        }

        return $tender;
    }

    private function invalid(string $message)
    {
        return response()->json(['error' => 'invalid_tender', 'message' => $message], 422);
    }

    private function deleted()
    {
        return response()->json(['error' => 'deleted', 'message' => 'Tender je u međuvremenu obrisan.'], 410);
    }
}
