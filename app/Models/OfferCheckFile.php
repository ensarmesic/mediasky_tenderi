<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Skenirani PDF ponude koji se provjerava. */
class OfferCheckFile extends Model
{
    public const KIND_PDF = 'pdf';

    protected $fillable = ['check_id', 'original_name', 'path', 'kind', 'mime_type', 'size', 'page_count', 'anthropic_file_id', 'anthropic_expires_at'];

    protected $casts = [
        'size' => 'integer',
        'page_count' => 'integer',
        'anthropic_expires_at' => 'datetime',
    ];

    protected $hidden = ['path', 'anthropic_file_id', 'anthropic_expires_at'];

    public function check(): BelongsTo
    {
        return $this->belongsTo(OfferCheck::class, 'check_id');
    }
}
