<?php

namespace App\Models;

use App\Services\Offers\OfferPricing;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Facades\DB;

/** Tender u kalkulatoru: jedan zajednički zapis na kojem rade svi korisnici. */
class CalculatorTender extends Model
{
    use SoftDeletes;

    private const HISTORY_KEEP = 100;
    private const HISTORY_MINUTES = 10;

    protected $guarded = [];

    protected $hidden = ['payload'];

    protected $casts = ['version' => 'integer', 'rows_count' => 'integer', 'net' => 'float', 'analysis_id' => 'integer', 'created_by' => 'integer'];

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function editor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }

    /** Sadržaj bez pretvaranja u nizove: prazan objekt {} mora ostati objekt i u pregledniku. */
    public function content(): object
    {
        return json_decode($this->payload) ?: (object) [];
    }

    /** Stanje tendera kao niz, za račun cijena. */
    public function state(): array
    {
        return json_decode($this->payload, true)['state'] ?? [];
    }

    public static function isBlank(object $state): bool
    {
        return !($state->rows ?? []) && !($state->categories ?? []) && trim((string) ($state->tenderName ?? '')) === '';
    }

    /** Kolone iz sadržaja tendera {label, analysisId, lot, state}; izdvojene da spisak ne čita cijeli sadržaj. */
    public static function columns(object $tender): array
    {
        $content = (object) ['label' => (string) ($tender->label ?? ''), 'state' => $tender->state];
        if ((int) ($tender->analysisId ?? 0) > 0) {
            $content->analysisId = (int) $tender->analysisId;
        }
        if (trim((string) ($tender->lot ?? '')) !== '') {
            $content->lot = trim((string) $tender->lot);
        }
        $payload = json_encode($content, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        $state = json_decode($payload, true)['state'];

        return [
            'name' => mb_substr(trim((string) ($state['tenderName'] ?? '')) ?: $content->label, 0, 500),
            'offer_number' => mb_substr(trim((string) ($state['offerNumber'] ?? '')), 0, 255),
            'analysis_id' => $content->analysisId ?? null,
            'lot' => mb_substr($content->lot ?? '', 0, 50),
            'rows_count' => count($state['rows'] ?? []),
            'net' => min(9999999999999999, OfferPricing::fromTenderState($state)['net']),
            'payload' => $payload,
        ];
    }

    /** Ranije stanje se čuva najviše jednom u deset minuta, i uvijek kad izmjena uklanja stavke. */
    public function keepHistory(int $newRowsCount): void
    {
        $history = DB::table('calculator_tender_history')->where('calculator_tender_id', $this->id);
        $last = (clone $history)->max('created_at');
        if ($newRowsCount >= $this->rows_count && $last && now()->diffInMinutes($last) < self::HISTORY_MINUTES) {
            return;
        }
        DB::table('calculator_tender_history')->insert([
            'calculator_tender_id' => $this->id, 'user_id' => $this->updated_by, 'version' => $this->version,
            'payload' => $this->payload, 'created_at' => now(),
        ]);
        $old = (clone $history)->orderByDesc('id')->offset(self::HISTORY_KEEP)->limit(1000)->pluck('id');
        if ($old->isNotEmpty()) {
            DB::table('calculator_tender_history')->whereIn('id', $old)->delete();
        }
    }

    public function summary(User $viewer): array
    {
        return [
            'id' => $this->uid,
            'name' => $this->name,
            'offer_number' => $this->offer_number,
            'analysis_id' => $this->analysis_id,
            'lot' => $this->lot,
            'rows' => $this->rows_count,
            'net' => $this->net,
            'version' => $this->version,
            'owner' => $this->creator?->displayName(),
            'editor' => $this->editor?->displayName(),
            'updated_at' => $this->updated_at?->toIso8601String(),
            'can_delete' => $this->canDelete($viewer),
        ];
    }

    public function canDelete(User $user): bool
    {
        return $user->is_admin || $this->created_by === $user->id;
    }
}
