<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\Storage;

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

    public function isPdf(): bool
    {
        return $this->mime_type === 'application/pdf' || strtolower(pathinfo($this->original_name, PATHINFO_EXTENSION)) === 'pdf';
    }

    public function isWord(): bool
    {
        return strtolower(pathinfo($this->path, PATHINFO_EXTENSION)) === 'docx';
    }

    /** PDF verzija Word dokumenta, koju je korisnik dodao da se iz nje izdvajaju i popunjavaju prilozi. */
    public function pdfVersionPath(): string
    {
        return $this->path.'.pdf';
    }

    /** Datoteka iz koje se čitaju prilozi: sam PDF, ili dodana PDF verzija Word dokumenta; null ako je nema. */
    public function annexPath(): ?string
    {
        $path = $this->isPdf() ? $this->path : ($this->isWord() ? $this->pdfVersionPath() : null);

        return $path !== null && Storage::disk('local')->exists($path) ? $path : null;
    }

    public function analysis(): BelongsTo
    {
        return $this->belongsTo(TenderAnalysis::class, 'analysis_id');
    }
}
