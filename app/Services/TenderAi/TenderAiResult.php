<?php

namespace App\Services\TenderAi;

final class TenderAiResult
{
    /**
     * @param  array|string  $content  strukturisan rezultat analize ili tekst odgovora
     */
    public function __construct(
        public readonly array|string $content,
        public readonly string $model,
        public readonly int $inputTokens = 0,
        public readonly int $outputTokens = 0,
        public readonly float $costUsd = 0.0,
    ) {
    }
}
