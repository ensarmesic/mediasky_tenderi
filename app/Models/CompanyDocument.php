<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/** Firmeni dokument iz arhive (uvjerenje, certifikat, potvrda) s rokom upotrebljivosti. */
class CompanyDocument extends Model
{
    /** Uvjerenja koja izabrani ponuđač dostavlja, ne starija od tri mjeseca (čl. 72 st. (3) ZJN). */
    public const THREE_MONTH_RULE = ['court_criminal', 'court_bih', 'bankruptcy', 'contributions', 'taxes_direct', 'taxes_indirect'];

    public const EXPIRING_DAYS = 21;

    /** tip => [naziv, ključne riječi za uparivanje s uslovima iz tenderske dokumentacije] */
    public const TYPES = [
        'court_criminal' => ['Uvjerenje suda o nekažnjavanju (po sjedištu)', ['nekažnjav', 'krivičn', 'pravosnažn', 'organizovan', 'organiziran', 'korupcij', 'pranje novca', 'prevar']],
        'court_bih' => ['Uvjerenje Suda BiH o nekažnjavanju', ['suda bih', 'sud bih', 'suda bosne']],
        'bankruptcy' => ['Uvjerenje o stečaju i likvidaciji', ['stečaj', 'likvidac', 'obustavljanja poslovne']],
        'contributions' => ['Uvjerenje o izmirenim doprinosima (PIO, zdravstvo)', ['doprinos', 'penzi', 'invalidsk', 'zdravstven', 'pio', 'mio']],
        'taxes_direct' => ['Uvjerenje o izmirenim direktnim porezima', ['direktnih poreza', 'direktne poreze', 'porezn', 'poreske uprave']],
        'taxes_indirect' => ['Uvjerenje UIO o izmirenim indirektnim porezima', ['indirektn', 'uio', 'uprave za indirektno']],
        'registry' => ['Izvod iz sudskog registra / rješenje o registraciji', ['sudskog registra', 'sudski registar', 'registraci', 'upisu u', 'izvod iz']],
        'license' => ['Licenca, dozvola ili ovlaštenje', ['licenc', 'dozvol', 'ovlašten']],
        'iso' => ['Certifikat kvaliteta (ISO i sl.)', ['iso', 'certifikat', 'standard kvalitet', 'upravljanja kvalitet']],
        'balance' => ['Bilans uspjeha / bilans stanja', ['bilans', 'promet', 'finansijsk']],
        'bank' => ['Potvrda banke (solventnost, blokade)', ['banke', 'bankovn', 'solventn', 'blokad']],
        'employees' => ['Uvjerenje o broju zaposlenih (PU, PIO/MIO)', ['zaposlen', 'radnik', 'osoblj', 'kadrov']],
        'reference' => ['Potvrda o uredno izvršenom ugovoru (referenca)', ['referenc', 'izvršenih ugovora', 'uredno izvršen', 'potvrda o uredno']],
        'insurance' => ['Polisa osiguranja', ['osiguranj', 'polis']],
        'other' => ['Ostalo', []],
    ];

    protected $fillable = [
        'title', 'type', 'issued_at', 'valid_until', 'path', 'original_name', 'mime_type', 'size', 'notes', 'uploaded_by',
    ];

    protected $casts = [
        'issued_at' => 'date:Y-m-d',
        'valid_until' => 'date:Y-m-d',
        'size' => 'integer',
    ];

    protected $hidden = ['path'];

    public static function typeLabel(string $type): string
    {
        return self::TYPES[$type][0] ?? self::TYPES['other'][0];
    }

    /** Do kada se dokument može koristiti u ponudi. */
    public function usableUntil(): ?Carbon
    {
        $candidates = [];
        if ($this->valid_until) {
            $candidates[] = $this->valid_until->copy();
        }
        if ($this->issued_at && in_array($this->type, self::THREE_MONTH_RULE, true)) {
            $candidates[] = $this->issued_at->copy()->addMonthsNoOverflow(3);
        }

        return $candidates ? min($candidates) : null;
    }

    /** valid | expiring | expired | unknown */
    public function status(): string
    {
        $until = $this->usableUntil();
        if (!$until) {
            return 'unknown';
        }
        $today = now()->startOfDay();
        if ($until->lt($today)) {
            return 'expired';
        }

        return $until->lte($today->copy()->addDays(self::EXPIRING_DAYS)) ? 'expiring' : 'valid';
    }

    public function toPublicArray(): array
    {
        return [
            'id' => $this->id,
            'title' => $this->title,
            'type' => $this->type,
            'type_label' => self::typeLabel($this->type),
            'issued_at' => $this->issued_at?->format('Y-m-d'),
            'valid_until' => $this->valid_until?->format('Y-m-d'),
            'usable_until' => $this->usableUntil()?->format('Y-m-d'),
            'three_month_rule' => in_array($this->type, self::THREE_MONTH_RULE, true),
            'status' => $this->status(),
            'has_file' => (bool) $this->path,
            'original_name' => $this->original_name,
            'size' => $this->size,
            'notes' => $this->notes,
            'updated_at' => $this->updated_at?->toIso8601String(),
        ];
    }

    /**
     * Upari dokumente iz arhive s tekstom uslova (dokaz, naziv) prema ključnim riječima tipa.
     *
     * @param  iterable<self>  $documents
     */
    public static function matchText(string $text, iterable $documents): array
    {
        $haystack = mb_strtolower($text, 'UTF-8');
        $matches = [];
        foreach ($documents as $document) {
            foreach (self::TYPES[$document->type][1] ?? [] as $keyword) {
                if ($keyword !== '' && str_contains($haystack, $keyword)) {
                    $matches[] = $document;
                    break;
                }
            }
        }

        return $matches;
    }
}
