<?php

namespace App\Http\Middleware;

use App\Services\TenderAi\AiUsage;
use Closure;
use Illuminate\Http\Request;

/**
 * Mjesečni AI budžet aplikacije (ANTHROPIC_MONTHLY_BUDGET_USD). Kada procijenjena potrošnja u tekućem mjesecu
 * dostigne budžet, novi Claude zahtjevi se odbijaju s jasnom porukom. Prazno ili 0 znači bez ograničenja.
 * Ovo je dodatna zaštita; tačan limit potrošnje postavlja se i u Claude Console.
 */
class EnsureAiBudget
{
    public function handle(Request $request, Closure $next)
    {
        $budget = self::budget();
        if ($budget > 0 && AiUsage::thisMonth() >= $budget) {
            return response()->json([
                'error' => 'ai_budget_exceeded',
                'message' => sprintf(
                    'Mjesečni AI budžet ($%s) je potrošen. Administrator ga može povećati u .env (ANTHROPIC_MONTHLY_BUDGET_USD).',
                    number_format($budget, 2, ',', '.'),
                ),
            ], 429);
        }

        return $next($request);
    }

    public static function budget(): float
    {
        return max(0.0, (float) config('services.anthropic.monthly_budget_usd', 0));
    }
}
