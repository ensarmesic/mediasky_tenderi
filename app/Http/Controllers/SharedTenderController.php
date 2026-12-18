<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Services\Offers\OfferPricing;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Kalkulacije kolega, samo za gledanje i kopiranje. Svako uređuje isključivo svoje tendere, jer se stanje
 * kalkulatora čuva u cjelini i dvoje ljudi u istom tenderu bi jedno drugom pregazili cijene.
 */
class SharedTenderController extends Controller
{
    public function index(Request $request)
    {
        $items = [];
        foreach ($this->bundles($request->attributes->get('user')->id) as [$owner, $tenders]) {
            foreach ($tenders as $tender) {
                $pricing = OfferPricing::fromTenderState($tender['state']);
                $items[] = $this->summary($owner, $tender, $pricing);
            }
        }
        usort($items, fn ($a, $b) => strcmp($b['updated_at'], $a['updated_at']));

        return response()->json(['items' => $items]);
    }

    public function show(Request $request, int $userId, string $tenderId)
    {
        foreach ($this->bundles($request->attributes->get('user')->id, $userId) as [$owner, $tenders]) {
            foreach ($tenders as $tender) {
                if ((string) ($tender['id'] ?? '') === $tenderId) {
                    $pricing = OfferPricing::fromTenderState($tender['state']);

                    return response()->json($this->summary($owner, $tender, $pricing) + ['lots' => $pricing['lots'], 'state' => $tender['state']]);
                }
            }
        }
        abort(404);
    }

    /** @return list<array{0: User, 1: list<array>}> tenderi sa stavkama, po korisniku */
    private function bundles(int $exceptUserId, ?int $onlyUserId = null): array
    {
        $users = User::all()->keyBy('id');
        $states = DB::table('app_state')->where('user_id', '!=', $exceptUserId)
            ->when($onlyUserId !== null, fn ($q) => $q->where('user_id', $onlyUserId))->get(['user_id', 'payload']);
        $out = [];
        foreach ($states as $state) {
            $bundle = json_decode($state->payload, true);
            $tenders = is_array($bundle['allTenders'] ?? null) ? $bundle['allTenders'] : [];
            $tenders = array_values(array_filter($tenders, fn ($t) => is_array($t) && is_array($t['state']['rows'] ?? null) && $t['state']['rows']));
            if ($tenders && $users->has($state->user_id)) {
                $out[] = [$users[$state->user_id], $tenders];
            }
        }

        return $out;
    }

    private function summary(User $owner, array $tender, array $pricing): array
    {
        return [
            'user_id' => $owner->id,
            'owner' => trim((string) $owner->name) ?: $owner->username,
            'id' => (string) ($tender['id'] ?? ''),
            'name' => $pricing['name'] ?: (string) ($tender['label'] ?? 'Tender'),
            'offer_number' => (string) ($tender['state']['offerNumber'] ?? ''),
            'updated_at' => (string) ($tender['updatedAt'] ?? ''),
            'analysis_id' => (int) ($tender['analysisId'] ?? 0) ?: null,
            'lot' => (string) ($tender['lot'] ?? ''),
            'rows' => count($tender['state']['rows']),
            'net' => $pricing['net'],
            'vat_rate' => $pricing['vat_rate'],
        ];
    }
}
