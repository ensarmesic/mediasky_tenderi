<?php

namespace App\Services\Offers;

use App\Models\CompanyDocument;
use App\Models\CompanyProfile;
use App\Models\CompanyReference;

/** Podaci firme koje Claude dobija za procjenu učešća i nacrte dopisa. */
final class CompanyContext
{
    /** Polja profila koja nisu potrebna Claude-u (lični podaci). */
    private const PRIVATE_FIELDS = ['director_id_card', 'director_id_issued_by'];

    public static function build(): array
    {
        $profile = array_diff_key(CompanyProfile::current()->values(), array_flip(self::PRIVATE_FIELDS));

        return [
            'today' => now()->toDateString(),
            'profile' => array_filter($profile, fn ($v) => $v !== '' && $v !== null),
            'references' => CompanyReference::with('document')->orderByDesc('completed_at')->get()->map(fn (CompanyReference $r) => [
                'subject' => $r->subject,
                'client' => $r->client,
                'type' => CompanyReference::CONTRACT_TYPES[$r->contract_type] ?? $r->contract_type,
                'value_km' => $r->value,
                'value_includes_vat' => $r->value_includes_vat,
                'started_at' => $r->started_at?->format('Y-m-d'),
                'completed_at' => $r->completed_at?->format('Y-m-d'),
                'location' => $r->location,
                'has_confirmation' => (bool) $r->document_id,
            ])->values()->all(),
            'documents' => CompanyDocument::orderBy('type')->get()->map(fn (CompanyDocument $d) => [
                'title' => $d->title,
                'type' => CompanyDocument::typeLabel($d->type),
                'issued_at' => $d->issued_at?->format('Y-m-d'),
                'usable_until' => $d->usableUntil()?->format('Y-m-d'),
                'status' => $d->status(),
            ])->values()->all(),
        ];
    }
}
