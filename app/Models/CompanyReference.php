<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Referenca firme: izvršen ugovor koji se navodi kao dokaz tehničke i profesionalne sposobnosti. */
class CompanyReference extends Model
{
    public const CONTRACT_TYPES = ['works' => 'Radovi', 'goods' => 'Robe', 'services' => 'Usluge'];

    protected $fillable = [
        'client', 'subject', 'contract_type', 'value', 'value_includes_vat', 'started_at', 'completed_at',
        'location', 'description', 'document_id', 'analysis_id',
    ];

    protected $casts = [
        'value' => 'float',
        'value_includes_vat' => 'boolean',
        'started_at' => 'date:Y-m-d',
        'completed_at' => 'date:Y-m-d',
    ];

    public function document(): BelongsTo
    {
        return $this->belongsTo(CompanyDocument::class, 'document_id');
    }

    public function toPublicArray(): array
    {
        return [
            'id' => $this->id,
            'client' => $this->client,
            'subject' => $this->subject,
            'contract_type' => $this->contract_type,
            'contract_type_label' => self::CONTRACT_TYPES[$this->contract_type] ?? $this->contract_type,
            'value' => $this->value,
            'value_includes_vat' => $this->value_includes_vat,
            'started_at' => $this->started_at?->format('Y-m-d'),
            'completed_at' => $this->completed_at?->format('Y-m-d'),
            'location' => $this->location,
            'description' => $this->description,
            'document_id' => $this->document_id,
            'document_title' => $this->document?->title,
            'has_confirmation' => (bool) $this->document_id,
        ];
    }
}
