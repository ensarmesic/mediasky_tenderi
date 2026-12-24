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
use App\Models\OfferCheck;
use App\Models\OfferCheckFile;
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
    private const FALLBACK_MODELS = ['claude-opus-5-6', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-6', 'claude-sonnet-5-5'];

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

        // Izmjena TD ili ponovljena analiza: ažurira se postojeća analiza, ne piše se nova.
        $previous = $analysis->previous_result ? TenderAnalysisSchema::normalize($analysis->previous_result) : null;
        $since = collect($analysis->revisions ?? [])->last()['at'] ?? null;
        $newDocuments = $documents->where('role', TenderDocument::ROLE_AMENDMENT)
            ->filter(fn ($d) => !$since || $d->created_at?->gt($since))->pluck('original_name')->values()->all();

        return $this->withFreshFilesOnFailure($documents, function () use ($documents, $previous, $newDocuments) {
            // Bez keša: upis u keš poskupljuje ulaz 25%, a isti zahtjev se ne ponavlja (pitanja koriste drugi model).
            $content = $this->documentBlocks($documents, cacheLast: false);
            $content[] = ['type' => 'text', 'text' => TenderAnalysisSchema::analysisInstruction(count($documents))
                ."\n\n".($previous ? AnalysisRevision::instruction($previous, $newDocuments) : TenderAnalysisSchema::outputFormatInstruction())];

            $message = $this->stream(
                task: 'analysis',
                maxTokens: $this->config['analysis_max_tokens'] ?? 128000,
                system: TenderAnalysisSchema::systemPrompt(),
                messages: [['role' => 'user', 'content' => $content]],
                // Šema analize je prevelika za strogi json_schema mod ("compiled grammar is too large"),
                // pa je šaljemo kao uputu u promptu, a odgovor svodimo na šemu u normalize().
                outputConfig: ['effort' => $this->effort('analysis')],
            );

            $decoded = self::decodeJsonObject($this->text($message));
            if ($decoded === null) {
                throw $this->unusable('invalid_output', $message);
            }

            if ($previous) {
                $revision = AnalysisRevision::apply($previous, $decoded) ?? throw $this->unusable('invalid_output', $message);

                return $this->result($revision['content'] + ['_revision' => array_diff_key($revision, ['content' => 1])], $message);
            }

            return $this->result(TenderAnalysisSchema::normalize($decoded), $message);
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
                task: 'question',
                maxTokens: $this->config['question_max_tokens'] ?? 16000,
                system: TenderAnalysisSchema::systemPrompt()."\n\n".TenderAnalysisSchema::questionInstruction(),
                messages: $messages,
                outputConfig: ['effort' => $this->effort('question')],
            );

            $text = trim($this->text($message));
            if ($text === '') {
                throw $this->unusable('invalid_output', $message);
            }

            return $this->result($text, $message);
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
            task: 'assessment',
            maxTokens: 32000,
            system: TenderAnalysisSchema::systemPrompt(),
            messages: [['role' => 'user', 'content' => $content]],
            outputConfig: [
                'effort' => $this->effort('assessment'),
                'format' => ['type' => 'json_schema', 'schema' => TenderAnalysisSchema::assessmentSchema()],
            ],
        );
        $decoded = self::decodeJsonObject($this->text($message));
        if ($decoded === null) {
            throw $this->unusable('invalid_output', $message);
        }

        return $this->result(TenderAnalysisSchema::normalizeAssessment($decoded), $message);
    }

    public function draft(TenderAnalysis $analysis, string $kind, string $instructions, array $company): TenderAiResult
    {
        // Dopis se piše iz već urađene analize (sa izvorima: član, stranica) i podataka firme.
        // Cijela dokumentacija se ne šalje ponovo: to je bilo ~10x više ulaznih tokena za isti dopis.
        $content = [[
            'type' => 'text',
            'text' => TenderAnalysisSchema::draftInstruction($kind, $company['today'] ?? now()->toDateString(), $instructions)
                ."\n\n<analiza>\n".$this->analysisJson($analysis)."\n</analiza>\n\n<firma>\n"
                .json_encode($company['profile'] ?? [], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT)."\n</firma>",
        ]];
        $message = $this->stream(
            task: 'draft',
            maxTokens: 24000,
            system: TenderAnalysisSchema::systemPrompt(),
            messages: [['role' => 'user', 'content' => $content]],
            outputConfig: ['effort' => $this->effort('draft')],
        );
        $text = trim($this->text($message));
        if ($text === '') {
            throw $this->unusable('invalid_output', $message);
        }

        return $this->result($text, $message);
    }

    public function readOpening(TenderAnalysis $analysis, array $company): TenderAiResult
    {
        $documents = $analysis->openingDocuments()->get();
        if ($documents->isEmpty()) {
            throw new TenderAiException('document_missing');
        }

        return $this->withFreshFilesOnFailure($documents, function () use ($documents, $company) {
            $content = $this->documentBlocks($documents, cacheLast: false);
            $content[] = ['type' => 'text', 'text' => OpeningRecordSchema::instruction()];
            $message = $this->stream(
                task: 'opening',
                maxTokens: 16000,
                system: OpeningRecordSchema::systemPrompt(),
                messages: [['role' => 'user', 'content' => $content]],
                outputConfig: ['effort' => $this->effort('opening')],
            );
            $decoded = self::decodeJsonObject($this->text($message));
            if ($decoded === null) {
                throw $this->unusable('invalid_output', $message);
            }

            return $this->result(OpeningRecordSchema::finalize($decoded, $company), $message);
        });
    }

    public function checkOffer(OfferCheck $check, array $context): TenderAiResult
    {
        $files = $check->files()->get();

        return $this->withFreshFilesOnFailure($files, function () use ($files, $context) {
            $content = [];
            foreach ($files as $index => $file) {
                $content[] = [
                    'type' => 'document',
                    'source' => ['type' => 'file', 'fileID' => $this->ensureUploaded($file)],
                    'title' => 'Skenirana ponuda, dokument '.($index + 1).': '.$file->original_name,
                ];
            }
            $content[] = ['type' => 'text', 'text' => OfferCheckSchema::instruction($context, count($files))];

            $message = $this->stream(
                task: 'offer_check',
                maxTokens: (int) ($this->config['offer_check_max_tokens'] ?? 128000),
                system: OfferCheckSchema::systemPrompt(),
                messages: [['role' => 'user', 'content' => $content]],
                outputConfig: ['effort' => $this->effort('offer_check')],
            );

            $decoded = self::decodeJsonObject($this->text($message));
            if ($decoded === null) {
                throw $this->unusable('invalid_output', $message);
            }

            return $this->result(OfferCheckSchema::finalize($decoded), $message);
        });
    }

    /** Rezultat analize bez pojedinačnih stavki predmjera (dovoljan je broj stavki i kategorije). */
    private function analysisJson(TenderAnalysis $analysis): string
    {
        $result = TenderAnalysisSchema::normalize($analysis->result ?? []);
        $items = $result['items'];
        unset($result['items']);
        $result['requirements'] = array_values(array_filter($result['requirements'], fn ($r) => !TenderAnalysisSchema::isExecution($r)));
        $result['items_summary'] = [
            'count' => count($items),
            'categories' => array_values(array_unique(array_map(fn ($i) => trim(($i['lot'] !== '' ? 'Lot '.$i['lot'].' – ' : '').$i['category']), $items))),
        ];

        return json_encode($result, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    }

    public function forgetFiles(array $files): void
    {
        foreach ($files as $file) {
            if (!$file->anthropic_file_id) {
                continue;
            }
            try {
                $this->client()->files->delete($file->anthropic_file_id);
            } catch (\Throwable $e) {
                Log::info('Brisanje fajla sa Anthropic servera nije uspjelo', ['file' => $file->id, 'error' => $e->getMessage()]);
            }
        }
    }

    public function forgetDocuments(TenderAnalysis $analysis): void
    {
        foreach (TenderDocument::where('analysis_id', $analysis->id)->whereNotNull('anthropic_file_id')->get() as $document) {
            try {
                $this->client()->files->delete($document->anthropic_file_id);
            } catch (\Throwable $e) {
                Log::info('Brisanje dokumenta sa Anthropic servera nije uspjelo', ['document' => $document->id, 'error' => $e->getMessage()]);
            }
        }
    }

    /** Model za zadatak (analysis, question, assessment, draft); bez posebne postavke vrijedi ANTHROPIC_MODEL. */
    public function modelFor(string $task): string
    {
        $model = trim((string) ($this->config[$task.'_model'] ?? ''));
        if ($model === '') {
            $model = trim((string) ($this->config['model'] ?? ''));
        }

        return $model !== '' ? $model : 'claude-sonnet-5-5';
    }

    private function effort(string $task): string
    {
        $effort = strtolower(trim((string) ($this->config[$task.'_effort'] ?? '')));

        return in_array($effort, ['low', 'medium', 'high', 'xhigh', 'max'], true) ? $effort : 'medium';
    }

    private function result(array|string $content, mixed $message): TenderAiResult
    {
        $usage = $message->usage;
        $input = (int) $usage->inputTokens;
        $read = (int) ($usage->cacheReadInputTokens ?? 0);
        $write = (int) ($usage->cacheCreationInputTokens ?? 0);
        $output = (int) $usage->outputTokens;

        return new TenderAiResult(
            $content,
            $message->model,
            $input + $read + $write,
            $output,
            ClaudePricing::cost((string) $message->model, $input, $output, $read, $write),
        );
    }

    /** Greška za odgovor koji je naplaćen, a ne može se iskoristiti. Tekst se čuva na serveru da plaćeni rad ne propadne. */
    private function unusable(string $code, mixed $message): TenderAiException
    {
        $text = $this->text($message);
        if ($text !== '') {
            $path = 'ai-neuspjelo/'.now()->format('Ymd-His').'-'.$code.'.txt';
            Storage::disk('local')->put($path, $text);
            Log::warning('Claude odgovor nije upotrebljiv', ['code' => $code, 'file' => $path]);
        }

        return new TenderAiException($code, paid: $this->result('', $message));
    }

    private function stream(string $task, int $maxTokens, string $system, array $messages, array $outputConfig): mixed
    {
        $model = $this->modelFor($task);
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
            throw $this->unusable('refused', $message);
        }
        if ($message->stopReason === 'max_tokens') {
            throw $this->unusable('truncated', $message);
        }

        return $message;
    }

    /** JSON objekt iz odgovora; podnosi markdown ograde, tekst oko objekta i sitne greške u zapisu. */
    public static function decodeJsonObject(string $text): ?array
    {
        $start = strpos($text, '{');
        $end = strrpos($text, '}');
        if ($start === false || $end === false || $end <= $start) {
            return null;
        }
        $json = substr($text, $start, $end - $start + 1);
        // Novi red unutar teksta i zarez prije zagrade nisu ispravan JSON, ali je sadržaj čitljiv i već plaćen.
        $strings = '/"(?:[^"\\\\]|\\\\.)*+"/s';
        foreach ([
            fn () => $json,
            fn () => preg_replace_callback($strings, fn ($m) => strtr($m[0], ["\r" => '', "\n" => '\\n', "\t" => '\\t']), $json),
            fn () => preg_replace('/"(?:[^"\\\\]|\\\\.)*+"(*SKIP)(*FAIL)|,(?=\s*[}\]])/s', '', preg_replace_callback($strings, fn ($m) => strtr($m[0], ["\r" => '', "\n" => '\\n', "\t" => '\\t']), $json) ?? ''),
        ] as $candidate) {
            $decoded = json_decode((string) $candidate(), true, 512, JSON_INVALID_UTF8_SUBSTITUTE);
            if (is_array($decoded)) {
                return $decoded;
            }
        }

        return null;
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

    /** Šalje PDF (ili tekst izvučen iz Word/Excel dokumenta) u Anthropic Files API, jednom po fajlu. */
    private function ensureUploaded(TenderDocument|OfferCheckFile $document): string
    {
        if ($document->anthropic_file_id && $document->anthropic_expires_at?->isAfter(now()->addHours(2))) {
            return $document->anthropic_file_id;
        }

        $disk = Storage::disk('local');
        $isPdf = $document->kind === TenderDocument::KIND_PDF || $document instanceof OfferCheckFile;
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
        if (str_contains($message, 'grammar') || str_contains($message, 'schema')) {
            return 'bad_request';
        }
        if (str_contains($message, 'prompt is too long') || str_contains($message, 'pages') || str_contains($message, 'too many tokens')) {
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
