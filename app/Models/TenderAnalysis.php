<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class TenderAnalysis extends Model
{
    public const STATUS_QUEUED = 'queued';
    public const STATUS_PROCESSING = 'processing';
    public const STATUS_COMPLETED = 'completed';
    public const STATUS_FAILED = 'failed';

    protected $fillable = [
        'user_id', 'title', 'status', 'error_code', 'error_message', 'result', 'progress',
        'submission_deadline', 'model', 'input_tokens', 'output_tokens', 'started_at', 'completed_at',
        'pipeline_status', 'offer_value', 'pipeline_note', 'assessment', 'assessment_status', 'assessment_error', 'assessed_at',
    ];

    public const PIPELINE = [
        'preparing' => 'U pripremi',
        'submitted' => 'Ponuda predata',
        'won' => 'Dobijeno',
        'lost' => 'Nije dobijeno',
        'skipped' => 'Ne učestvujemo',
    ];

    protected $casts = [
        'result' => 'array',
        'progress' => 'array',
        'submission_deadline' => 'date:Y-m-d',
        'started_at' => 'datetime',
        'completed_at' => 'datetime',
        'input_tokens' => 'integer',
        'cost_usd' => 'float',
        'previous_result' => 'array',
        'revisions' => 'array',
        'opening_record' => 'array',
        'output_tokens' => 'integer',
        'offer_value' => 'float',
        'assessment' => 'array',
        'assessed_at' => 'datetime',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** Tenderska dokumentacija i njene izmjene (ono što Claude analizira). */
    public function documents(): HasMany
    {
        return $this->hasMany(TenderDocument::class, 'analysis_id')
            ->whereIn('role', [TenderDocument::ROLE_TD, TenderDocument::ROLE_AMENDMENT])->orderBy('id');
    }

    /** Zapisnik o otvaranju ponuda (ne ulazi u analizu tendera). */
    public function openingDocuments(): HasMany
    {
        return $this->hasMany(TenderDocument::class, 'analysis_id')->where('role', TenderDocument::ROLE_OPENING)->orderBy('id');
    }

    public function questions(): HasMany
    {
        return $this->hasMany(TenderQuestion::class, 'analysis_id')->orderBy('id');
    }

    /** Da li je korisnik zadužen za neku stavku checkliste ove analize. */
    public function isAssignedTo(int $userId): bool
    {
        foreach ($this->progress ?? [] as $entry) {
            if ((int) ($entry['assignee_id'] ?? 0) === $userId) {
                return true;
            }
        }

        return false;
    }

    /**
     * Zaduženja iz checkliste: [section, index, naziv stavke, rok, urađeno, zaduženi].
     *
     * @return list<array>
     */
    public function assignments(): array
    {
        $result = $this->result ?? [];
        $fields = ['requirements' => 'title', 'required_documents' => 'name', 'risks' => 'title', 'clarifications' => 'question'];
        $out = [];
        foreach ($this->progress ?? [] as $key => $entry) {
            if (empty($entry['assignee_id'])) {
                continue;
            }
            [$section, $index] = array_pad(explode('.', (string) $key, 2), 2, null);
            $item = $result[$section][(int) $index] ?? null;
            if (!$item || !isset($fields[$section])) {
                continue;
            }
            $out[] = [
                'analysis_id' => $this->id,
                'tender' => $this->title,
                'section' => $section,
                'index' => (int) $index,
                'title' => (string) ($item[$fields[$section]] ?? ''),
                'due' => $entry['due'] ?? null,
                'done' => (bool) ($entry['done'] ?? false),
                'assignee_id' => (int) $entry['assignee_id'],
            ];
        }

        return $out;
    }

    /** Posljednja provjera skenirane ponude (za status u listama i na pregledu). */
    public function latestOfferCheck(): HasOne
    {
        return $this->hasOne(OfferCheck::class, 'analysis_id')->latestOfMany();
    }

    public function offerChecks(): HasMany
    {
        return $this->hasMany(OfferCheck::class, 'analysis_id')->latest('id');
    }

    public function drafts(): HasMany
    {
        return $this->hasMany(TenderDraft::class, 'analysis_id')->orderBy('id');
    }

    public function isBusy(): bool
    {
        return in_array($this->status, [self::STATUS_QUEUED, self::STATUS_PROCESSING], true);
    }

    public function storageDirectory(): string
    {
        return 'tenders/'.$this->id;
    }

    /** Kratak pregled za liste i dashboard. */
    /** Status posljednje provjere ponude: null ako je nije bilo. */
    private function offerCheckSummary(): ?array
    {
        $check = $this->latestOfferCheck;
        if (!$check) {
            return null;
        }
        $counts = $check->result['counts'] ?? [];

        return [
            'id' => $check->id,
            'status' => $check->status,
            'verdict' => $check->result['verdict'] ?? null,
            'critical' => (int) ($counts['critical'] ?? 0),
            'major' => (int) ($counts['major'] ?? 0),
            'completed_at' => $check->completed_at?->toIso8601String(),
        ];
    }

    public function toSummary(): array
    {
        $result = $this->result ?? [];
        // Tehnički zahtjevi bez dokaza uz ponudu (za izvođenje) ne ulaze u spremnost; isto pravilo u analysis.js.
        $requirements = array_filter($result['requirements'] ?? [], fn ($r) => ($r['category'] ?? '') !== 'technical_specification' || ($r['evidence_stage'] ?? '') === 'with_offer');
        $progress = $this->progress ?? [];
        $done = 0;
        foreach (array_keys($requirements) as $index) {
            if (!empty($progress['requirements.'.$index]['done'])) {
                $done++;
            }
        }

        return [
            'id' => $this->id,
            'title' => $this->title,
            'status' => $this->status,
            'error_message' => $this->error_message,
            'contracting_authority' => $result['overview']['contracting_authority'] ?? '',
            'procurement_number' => $result['overview']['procurement_number'] ?? '',
            'estimated_value' => $result['overview']['estimated_value'] ?? '',
            'submission_deadline' => $this->submission_deadline?->format('Y-m-d'),
            'requirements_total' => count($requirements),
            'requirements_done' => $done,
            'items_total' => count($result['items'] ?? []),
            'high_risks' => count(array_filter($result['risks'] ?? [], fn ($r) => ($r['severity'] ?? '') === 'high')),
            'documents_count' => $this->documents_count ?? $this->documents()->count(),
            'cost_usd' => round((float) $this->cost_usd, 4),
            'offer_check' => $this->offerCheckSummary(),
            'owner' => $this->user?->username,
            'pipeline_status' => $this->pipeline_status ?? 'preparing',
            'offer_value' => $this->offer_value,
            'verdict' => $this->assessment['verdict'] ?? null,
            'created_at' => $this->created_at?->toIso8601String(),
            'completed_at' => $this->completed_at?->toIso8601String(),
        ];
    }
}
