<?php

namespace App\Services\TenderAi;

use Anthropic\Client;
use Anthropic\Core\Exceptions\APIConnectionException;
use Anthropic\Core\Exceptions\APIStatusException;
use Anthropic\Core\Exceptions\AuthenticationException;
use Anthropic\Core\Exceptions\BadRequestException;
use Anthropic\Core\Exceptions\ContentTooLargeException;
use Anthropic\Core\Exceptions\NotFoundException;
use Anthropic\Core\Exceptions\OverloadedException;
use Anthropic\Core\Exceptions\PaymentRequiredException;
use Anthropic\Core\Exceptions\PermissionDeniedException;
use Anthropic\Core\Exceptions\RateLimitException;
use Anthropic\Core\FileParam;
use Anthropic\Lib\Credentials\DefaultCredentials;
use Anthropic\Lib\Streaming\MessageAccumulator;
use App\Models\TenderAnalysis;
use App\Models\TenderDocument;
use App\Models\TenderQuestion;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;

/**
 * Claude integracija preko zvaničnog Anthropic PHP SDK-a.
 *
 * Dokumenti se jednom šalju na Files API i zatim referenciraju po ID-u, tako da
 * zahtjevi ostaju mali i za veliku dokumentaciju, a pitanja ne šalju PDF ponovo.
 */
class ClaudeTenderAiClient implements TenderAiClient
{
    private const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
    private const FALLBACK_MODELS = ['claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5'];

    public function __construct(private readonly array $config, private ?Client $client = null)
    {
    }

    /** missing | api_key | profile */
    public static function credentialSource(?string $configuredKey): string
    {
        // getenv() vraća false za nepostojeću varijablu, zato se poredi kao string.
        $present = fn ($value) => is_string($value) && trim($value) !== '';
        if ($present($configuredKey) || $present(getenv('ANTHROPIC_API_KEY')) || $present(getenv('ANTHROPIC_AUTH_TOKEN'))) {
            return 'api_key';
        }
        try {
            return DefaultCredentials::resolve() !== null ? 'profile' : 'missing';
        } catch (\Throwable) {
            return 'missing';
        }
    }

    public function analyze(TenderAnalysis $analysis): TenderAiResult
    {
        $documents = $analysis->documents()->get();

        return $this->withFreshFilesOnFailure($documents, function () use ($documents) {
            $content = $this->documentBlocks($documents, cacheLast: false);
            $content[] = ['type' => 'text', 'text' => TenderAnalysisSchema::analysisInstruction(count($documents))];

            $message = $this->stream(
                maxTokens: $this->config['analysis_max_tokens'] ?? 64000,
                system: TenderAnalysisSchema::systemPrompt(),
                messages: [['role' => 'user', 'content' => $content]],
                outputConfig: [
                    'effort' => $this->config['analysis_effort'] ?? 'high',
                    'format' => ['type' => 'json_schema', 'schema' => TenderAnalysisSchema::jsonSchema()],
                ],
            );

            $decoded = json_decode($this->text($message), true);
            if (!is_array($decoded)) {
                throw new TenderAiException('invalid_output');
            }

            return new TenderAiResult(
                TenderAnalysisSchema::normalize($decoded),
                $message->model,
                $this->inputTokens($message),
                $message->usage->outputTokens,
            );
        });
    }

    public function answer(TenderAnalysis $analysis, TenderQuestion $question, array $history): TenderAiResult
    {
        $documents = $analysis->documents()->get();

        return $this->withFreshFilesOnFailure($documents, function () use ($documents, $question, $history) {
            // Dokumenti idu prvi i nose cache oznaku, pa se kod sljedećih pitanja čitaju iz keša.
            $first = $this->documentBlocks($documents, cacheLast: true);
            $turns = [...$history, $question];
            $messages = [];
            foreach ($turns as $index => $turn) {
                $questionText = ['type' => 'text', 'text' => 'Pitanje: '.$turn->question];
                $messages[] = ['role' => 'user', 'content' => $index === 0 ? [...$first, $questionText] : [$questionText]];
                if ($turn !== $question) {
                    $messages[] = ['role' => 'assistant', 'content' => (string) $turn->answer];
                }
            }

            $message = $this->stream(
                maxTokens: $this->config['question_max_tokens'] ?? 16000,
                system: TenderAnalysisSchema::systemPrompt()."\n\n".TenderAnalysisSchema::questionInstruction(),
                messages: $messages,
                outputConfig: ['effort' => $this->config['question_effort'] ?? 'medium'],
            );

            $text = trim($this->text($message));
            if ($text === '') {
                throw new TenderAiException('invalid_output');
            }

            return new TenderAiResult($text, $message->model, $this->inputTokens($message), $message->usage->outputTokens);
        });
    }

    public function assess(TenderAnalysis $analysis, array $company): TenderAiResult
    {
        $content = [[
            'type' => 'text',
            'text' => TenderAnalysisSchema::assessmentInstruction($company['today'] ?? now()->toDateString())
                ."\n\n<analiza>\n".$this->analysisJson($analysis)."\n</analiza>\n\n<firma>\n"
                .json_encode($company, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT)."\n</firma>",
        ]];

        $message = $this->stream(
            maxTokens: 32000,
            system: TenderAnalysisSchema::systemPrompt(),
            messages: [['role' => 'user', 'content' => $content]],
            outputConfig: [
                'effort' => $this->config['analysis_effort'] ?? 'high',
                'format' => ['type' => 'json_schema', 'schema' => TenderAnalysisSchema::assessmentSchema()],
            ],
        );
        $decoded = json_decode($this->text($message), true);
        if (!is_array($decoded)) {
            throw new TenderAiException('invalid_output');
        }

        return new TenderAiResult(TenderAnalysisSchema::normalizeAssessment($decoded), $message->model, $this->inputTokens($message), $message->usage->outputTokens);
    }

    public function draft(TenderAnalysis $analysis, string $kind, string $instructions, array $company): TenderAiResult
    {
        $documents = $analysis->documents()->get();

        return $this->withFreshFilesOnFailure($documents, function () use ($analysis, $documents, $kind, $instructions, $company) {
            $content = $this->documentBlocks($documents, cacheLast: true);
            $content[] = [
                'type' => 'text',
                'text' => TenderAnalysisSchema::draftInstruction($kind, $company['today'] ?? now()->toDateString(), $instructions)
                    ."\n\n<analiza>\n".$this->analysisJson($analysis)."\n</analiza>\n\n<firma>\n"
                    .json_encode($company['profile'] ?? [], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT)."\n</firma>",
            ];
            $message = $this->stream(
                maxTokens: 24000,
                system: TenderAnalysisSchema::systemPrompt(),
                messages: [['role' => 'user', 'content' => $content]],
                outputConfig: ['effort' => $this->config['analysis_effort'] ?? 'high'],
            );
            $text = trim($this->text($message));
            if ($text === '') {
                throw new TenderAiException('invalid_output');
            }

            return new TenderAiResult($text, $message->model, $this->inputTokens($message), $message->usage->outputTokens);
        });
    }

    /** Rezultat analize bez pojedinačnih stavki predmjera (dovoljan je broj stavki i kategorije). */
    private function analysisJson(TenderAnalysis $analysis): string
    {
        $result = TenderAnalysisSchema::normalize($analysis->result ?? []);
        $items = $result['items'];
        unset($result['items']);
        $result['items_summary'] = [
            'count' => count($items),
            'categories' => array_values(array_unique(array_map(fn ($i) => trim(($i['lot'] !== '' ? 'Lot '.$i['lot'].' – ' : '').$i['category']), $items))),
        ];

        return json_encode($result, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    }

    public function forgetDocuments(TenderAnalysis $analysis): void
    {
        foreach ($analysis->documents()->whereNotNull('anthropic_file_id')->get() as $document) {
            try {
                $this->client()->files->delete($document->anthropic_file_id);
            } catch (\Throwable $e) {
                Log::info('Brisanje dokumenta sa Anthropic servera nije uspjelo', ['document' => $document->id, 'error' => $e->getMessage()]);
            }
        }
    }

    private function stream(int $maxTokens, string $system, array $messages, array $outputConfig): mixed
    {
        $model = $this->config['model'] ?? 'claude-opus-5-5';
        // Ako sigurnosni klasifikator odbije zahtjev, API ga automatski ponavlja na rezervnom modelu.
        // Server-side fallback postoji samo za neke modele (npr. ne za Haiku), ostalima se ne šalje.
        $fallback = in_array($model, self::FALLBACK_MODELS, true) || str_starts_with($model, 'claude-fable-');

        try {
            $stream = $this->client()->beta->messages->createStream(
                maxTokens: $maxTokens,
                messages: $messages,
                model: $model,
                system: [['type' => 'text', 'text' => $system]],
                thinking: ['type' => 'adaptive'],
                outputConfig: $outputConfig,
                fallbacks: $fallback ? 'default' : null,
                betas: $fallback ? [self::FALLBACK_BETA] : null,
            );

            $accumulator = MessageAccumulator::forBetaMessages();
            foreach ($stream as $event) {
                $accumulator->accumulate($event);
            }
            $message = $accumulator->message();
        } catch (TenderAiException $e) {
            throw $e;
        } catch (\Throwable $e) {
            throw $this->translate($e);
        }

        if ($message->stopReason === 'refusal') {
            throw new TenderAiException('refused');
        }
        if ($message->stopReason === 'max_tokens') {
            throw new TenderAiException('truncated');
        }

        return $message;
    }

    /** Spaja tekst svih text blokova (nakon eventualnog prelaska na rezervni model). */
    private function text(mixed $message): string
    {
        $text = '';
        foreach ($message->content as $block) {
            if (($block->type ?? null) === 'text') {
                $text .= $block->text;
            }
        }

        return $text;
    }

    private function inputTokens(mixed $message): int
    {
        $usage = $message->usage;

        return (int) $usage->inputTokens + (int) ($usage->cacheReadInputTokens ?? 0) + (int) ($usage->cacheCreationInputTokens ?? 0);
    }

    /**
     * @param  iterable<TenderDocument>  $documents
     */
    private function documentBlocks(iterable $documents, bool $cacheLast): array
    {
        $blocks = [];
        $number = 0;
        foreach ($documents as $document) {
            $number++;
            $blocks[] = [
                'type' => 'document',
                'source' => ['type' => 'file', 'fileID' => $this->ensureUploaded($document)],
                'title' => "Dokument {$number}: {$document->original_name}",
            ];
        }
        if ($cacheLast && $blocks) {
            $blocks[array_key_last($blocks)]['cacheControl'] = ['type' => 'ephemeral'];
        }

        return $blocks;
    }

    private function ensureUploaded(TenderDocument $document): string
    {
        if ($document->anthropic_file_id && $document->anthropic_expires_at?->isAfter(now()->addHours(2))) {
            return $document->anthropic_file_id;
        }

        $disk = Storage::disk('local');
        $isPdf = $document->kind === TenderDocument::KIND_PDF;
        $sourcePath = $isPdf ? $document->path : $document->path.'.txt';
        if (!$disk->exists($sourcePath)) {
            throw new TenderAiException('document_missing');
        }

        $name = $isPdf ? $document->original_name : pathinfo($document->original_name, PATHINFO_FILENAME).'.txt';
        $ttl = max(3600, min(7776000, (int) ($this->config['file_ttl'] ?? 7776000)));

        try {
            $file = $this->client()->files->upload(
                file: FileParam::fromString($disk->get($sourcePath), $name, contentType: $isPdf ? 'application/pdf' : 'text/plain'),
                expiresInSeconds: $ttl,
            );
        } catch (TenderAiException $e) {
            throw $e;
        } catch (\Throwable $e) {
            throw $this->translate($e);
        }

        $document->forceFill([
            'anthropic_file_id' => $file->id,
            'anthropic_expires_at' => $file->expiresAt ? \Illuminate\Support\Carbon::instance($file->expiresAt) : now()->addSeconds($ttl),
        ])->save();

        return $file->id;
    }

    /**
     * Ako je neki ranije uploadovan fajl u međuvremenu obrisan ili istekao, API vraća 400/404.
     * Tada fajlove šaljemo ponovo i zahtjev ponavljamo jednom.
     */
    private function withFreshFilesOnFailure(iterable $documents, callable $run): TenderAiResult
    {
        try {
            return $run();
        } catch (TenderAiException $e) {
            $previous = $e->getPrevious();
            $fileProblem = ($previous instanceof BadRequestException || $previous instanceof NotFoundException)
                && str_contains(strtolower($previous->getMessage()), 'file');
            if (!$fileProblem) {
                throw $e;
            }
            foreach ($documents as $document) {
                $document->forceFill(['anthropic_file_id' => null, 'anthropic_expires_at' => null])->save();
            }

            return $run();
        }
    }

    private function translate(\Throwable $e): TenderAiException
    {
        Log::warning('Claude zahtjev nije uspio', ['type' => $e::class, 'error' => $e->getMessage()]);

        $code = match (true) {
            $e instanceof AuthenticationException => self::credentialSource($this->config['key'] ?? null) === 'missing' ? 'not_configured' : 'auth_failed',
            $e instanceof PermissionDeniedException => 'auth_failed',
            $e instanceof PaymentRequiredException => 'billing',
            $e instanceof RateLimitException => 'rate_limited',
            $e instanceof OverloadedException => 'overloaded',
            $e instanceof ContentTooLargeException => 'too_large',
            $e instanceof BadRequestException => $this->badRequestCode($e),
            $e instanceof APIConnectionException => 'connection',
            $e instanceof APIStatusException => 'api_error',
            default => 'api_error',
        };

        return new TenderAiException($code, null, $e);
    }

    private function badRequestCode(BadRequestException $e): string
    {
        $message = strtolower($e->getMessage());
        if (str_contains($message, 'credit balance')) {
            return 'billing';
        }
        if (str_contains($message, 'too long') || str_contains($message, 'pages') || str_contains($message, 'too large') || str_contains($message, 'exceed')) {
            return 'too_large';
        }

        return 'bad_request';
    }

    private function client(): Client
    {
        if ($this->client === null) {
            // Bez ikakvih kredencijala ne šaljemo dokumente: odmah jasna poruka.
            if (self::credentialSource($this->config['key'] ?? null) === 'missing') {
                throw new TenderAiException('not_configured');
            }
            $key = $this->config['key'] ?? null;
            $this->client = is_string($key) && trim($key) !== '' ? new Client(apiKey: trim($key)) : new Client();
        }

        return $this->client;
    }
}
