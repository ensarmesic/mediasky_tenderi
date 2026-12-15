<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TenderQuestion extends Model
{
    protected $fillable = [
        'analysis_id', 'user_id', 'question', 'answer', 'status', 'error_message',
        'input_tokens', 'output_tokens',
    ];

    protected $casts = [
        'input_tokens' => 'integer',
        'cost_usd' => 'float',
        'output_tokens' => 'integer',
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
            'question' => $this->question,
            'answer' => $this->answer,
            'status' => $this->status,
            'error_message' => $this->error_message,
            'asked_by' => $this->user?->username,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
