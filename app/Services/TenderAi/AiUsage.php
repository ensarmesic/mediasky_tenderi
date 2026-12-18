<?php

namespace App\Services\TenderAi;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/** Dnevnik AI potrošnje: upis po zahtjevu i zbirovi za pregled, nalog i mjesečni budžet. */
final class AiUsage
{
    public static function record(TenderAiResult $result, string $task, ?int $userId, ?int $analysisId): void
    {
        DB::table('ai_usage_logs')->insert([
            'user_id' => $userId,
            'analysis_id' => $analysisId,
            'task' => $task,
            'model' => mb_substr($result->model, 0, 80),
            'input_tokens' => $result->inputTokens,
            'output_tokens' => $result->outputTokens,
            'cost_usd' => $result->costUsd,
            'created_at' => now(),
        ]);
    }

    /** Anthropic naplaćuje i odgovor koji se ne može iskoristiti (prekinut, nečitljiv, odbijen). */
    public static function recordFailed(TenderAiException $error, string $task, ?int $userId, ?int $analysisId): void
    {
        if ($error->paid) {
            self::record($error->paid, $task, $userId, $analysisId);
        }
    }

    /** Ukupan trošak u USD; $since = početak perioda, $userId = samo za korisnika (null = svi). */
    public static function total(?Carbon $since = null, ?int $userId = null): float
    {
        return round((float) DB::table('ai_usage_logs')
            ->when($since, fn ($q) => $q->where('created_at', '>=', $since))
            ->when($userId, fn ($q) => $q->where('user_id', $userId))
            ->sum('cost_usd'), 4);
    }

    public static function thisMonth(?int $userId = null): float
    {
        return self::total(now()->startOfMonth(), $userId);
    }

    /** Trošak ovog mjeseca po korisniku: [user_id => usd]. */
    public static function monthByUser(): array
    {
        return DB::table('ai_usage_logs')->where('created_at', '>=', now()->startOfMonth())
            ->groupBy('user_id')->selectRaw('user_id, SUM(cost_usd) as cost')
            ->pluck('cost', 'user_id')->map(fn ($v) => round((float) $v, 4))->all();
    }
}
