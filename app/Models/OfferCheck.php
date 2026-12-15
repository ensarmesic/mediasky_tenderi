<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** Jedna provjera skenirane ponude za tender (može ih biti više: nakon ispravki se ponovi). */
class OfferCheck extends Model
{
    public const STATUS_QUEUED = 'queued';
    public const STATUS_PROCESSING = 'processing';
    public const STATUS_COMPLETED = 'completed';
    public const STATUS_FAILED = 'failed';

    protected $fillable = ['analysis_id', 'user_id', 'status', 'note'];

    protected $casts = [
        'result' => 'array',
        'input_tokens' => 'integer',
        'output_tokens' => 'integer',
        'cost_usd' => 'float',
        'started_at' => 'datetime',
        'completed_at' => 'datetime',
    ];

    public function analysis(): BelongsTo
    {
        return $this->belongsTo(TenderAnalysis::class, 'analysis_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function files(): HasMany
    {
        return $this->hasMany(OfferCheckFile::class, 'check_id')->orderBy('id');
    }

    public function storageDirectory(): string
    {
        return 'offer-checks/'.$this->analysis_id.'/'.$this->id;
    }

    public function isBusy(): bool
    {
        return in_array($this->status, [self::STATUS_QUEUED, self::STATUS_PROCESSING], true);
    }

    /** Sažetak za listu provjera (bez cijelog izvještaja). */
    public function toSummary(): array
    {
        $result = $this->result ?? [];

        return [
            'id' => $this->id,
            'status' => $this->status,
            'error_message' => $this->error_message,
            'note' => $this->note,
            'verdict' => $result['verdict'] ?? null,
            'counts' => $result['counts'] ?? null,
            'pages_total' => $result['pages_total'] ?? null,
            'files' => $this->files->map(fn (OfferCheckFile $f) => [
                'id' => $f->id, 'name' => $f->original_name, 'size' => $f->size, 'page_count' => $f->page_count,
            ])->values(),
            'user' => $this->user?->name && $this->user->name !== $this->user->username ? $this->user->name : $this->user?->username,
            'cost_usd' => round((float) $this->cost_usd, 4),
            'created_at' => $this->created_at?->toIso8601String(),
            'started_at' => $this->started_at?->toIso8601String(),
            'completed_at' => $this->completed_at?->toIso8601String(),
        ];
    }
}
