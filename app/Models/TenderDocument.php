<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TenderDocument extends Model
{
    public const KIND_PDF = 'pdf';
    public const KIND_TEXT = 'text';

    public const ROLE_TD = 'td';
    public const ROLE_AMENDMENT = 'amendment';
    public const ROLE_OPENING = 'opening';

    protected $fillable = [
        'analysis_id', 'original_name', 'path', 'kind', 'mime_type', 'size',
        'anthropic_file_id', 'anthropic_expires_at', 'role',
    ];

    protected $casts = [
        'size' => 'integer',
        'anthropic_expires_at' => 'datetime',
    ];

    protected $hidden = ['path', 'anthropic_file_id', 'anthropic_expires_at'];

    public function analysis(): BelongsTo
    {
        return $this->belongsTo(TenderAnalysis::class, 'analysis_id');
    }
}
