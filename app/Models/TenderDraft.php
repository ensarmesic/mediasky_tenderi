<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Nacrt dopisa koji piše Claude: zahtjev za pojašnjenje TD ili žalba. */
class TenderDraft extends Model
{
    public const KINDS = [
        'clarification' => 'Zahtjev za pojašnjenje tenderske dokumentacije',
        'appeal' => 'Nacrt žalbe na tendersku dokumentaciju',
    ];

    protected $fillable = [
        'analysis_id', 'user_id', 'kind', 'instructions', 'content', 'status', 'error_message', 'input_tokens', 'output_tokens',
    ];

    public function analysis(): BelongsTo
    {
        return $this->belongsTo(TenderAnalysis::class, 'analysis_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function toPublicArray(): array
    {
        return [
            'id' => $this->id,
            'kind' => $this->kind,
            'kind_label' => self::KINDS[$this->kind] ?? $this->kind,
            'instructions' => $this->instructions,
            'content' => $this->content,
            'status' => $this->status,
            'error_message' => $this->error_message,
            'created_by' => $this->user?->username,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
