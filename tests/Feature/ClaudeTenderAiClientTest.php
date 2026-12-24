<?php

namespace Tests\Feature;

use Anthropic\Client;
use App\Models\TenderAnalysis;
use App\Models\TenderQuestion;
use App\Models\User;
use App\Services\TenderAi\ClaudePricing;
use App\Services\TenderAi\ClaudeTenderAiClient;
use App\Services\TenderAi\TenderAiException;
use GuzzleHttp\Client as GuzzleClient;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Response;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * Pokreće pravi Claude klijent (SDK) nad simuliranim HTTP odgovorima:
 * provjerava oblik zahtjeva prema Anthropic API-ju i čitanje streaming odgovora.
 */
class ClaudeTenderAiClientTest extends TestCase
{
    use RefreshDatabase;

    private array $history = [];

    private function client(array $responses, string $model = 'claude-opus-5-5'): ClaudeTenderAiClient
    {
        $stack = HandlerStack::create(new MockHandler($responses));
        $stack->push(Middleware::history($this->history));
        $guzzle = new GuzzleClient(['handler' => $stack]);
        $sdk = new Client(apiKey: 'test-key', requestOptions: [
            'transporter' => $guzzle,
            'streamingTransporter' => $guzzle,
            'maxRetries' => 0,
        ]);

        return new ClaudeTenderAiClient([
            'key' => 'test-key',
            'model' => $model,
            'analysis_effort' => 'high',
            'question_effort' => 'medium',
            'analysis_max_tokens' => 64000,
            'question_max_tokens' => 16000,
            'file_ttl' => 7776000,
        ], $sdk);
    }

    private function fileResponse(string $id): Response
    {
        return new Response(200, ['Content-Type' => 'application/json'], json_encode([
            'type' => 'file', 'id' => $id, 'created_at' => '2026-12-14T10:00:00Z', 'filename' => 'x',
            'mime_type' => 'application/pdf', 'size_bytes' => 10, 'downloadable' => false,
            'expires_at' => '2027-03-14T10:00:00Z',
        ]));
    }

    private function sse(array $textChunks, string $stopReason = 'end_turn'): Response
    {
        $events = [
            ['message_start', ['type' => 'message_start', 'message' => [
                'id' => 'msg_1', 'type' => 'message', 'role' => 'assistant', 'model' => 'claude-opus-5-5',
                'content' => [], 'stop_reason' => null, 'stop_sequence' => null,
                'usage' => ['input_tokens' => 120, 'output_tokens' => 1, 'cache_read_input_tokens' => 30, 'cache_creation_input_tokens' => 0],
            ]]],
            ['content_block_start', ['type' => 'content_block_start', 'index' => 0, 'content_block' => ['type' => 'text', 'text' => '']]],
        ];
        foreach ($textChunks as $chunk) {
            $events[] = ['content_block_delta', ['type' => 'content_block_delta', 'index' => 0, 'delta' => ['type' => 'text_delta', 'text' => $chunk]]];
        }
        $events[] = ['content_block_stop', ['type' => 'content_block_stop', 'index' => 0]];
        $events[] = ['message_delta', ['type' => 'message_delta', 'delta' => ['stop_reason' => $stopReason, 'stop_sequence' => null], 'usage' => ['output_tokens' => 77]]];
        $events[] = ['message_stop', ['type' => 'message_stop']];

        $body = '';
        foreach ($events as [$name, $data]) {
            $body .= "event: {$name}\ndata: ".json_encode($data)."\n\n";
        }

        return new Response(200, ['Content-Type' => 'text/event-stream'], $body);
    }

    private function analysisWithDocuments(): TenderAnalysis
    {
        Storage::fake('local');
        $user = User::create(['name' => 'T', 'username' => 'tester', 'email' => 't@test.local', 'password' => 'secret1', 'is_admin' => false, 'is_active' => true]);
        $analysis = TenderAnalysis::create(['user_id' => $user->id, 'title' => 'Test', 'status' => 'processing']);
        Storage::disk('local')->put('tenders/'.$analysis->id.'/1.pdf', '%PDF-1.4 test');
        Storage::disk('local')->put('tenders/'.$analysis->id.'/2.docx', 'PK');
        Storage::disk('local')->put('tenders/'.$analysis->id.'/2.docx.txt', 'Tehnička specifikacija');
        $analysis->documents()->create(['original_name' => 'TD.pdf', 'path' => 'tenders/'.$analysis->id.'/1.pdf', 'kind' => 'pdf', 'mime_type' => 'application/pdf', 'size' => 13]);
        $analysis->documents()->create(['original_name' => 'Spec.docx', 'path' => 'tenders/'.$analysis->id.'/2.docx', 'kind' => 'text', 'mime_type' => 'application/zip', 'size' => 2]);

        return $analysis;
    }

    public function test_analysis_uploads_files_and_sends_structured_request(): void
    {
        $analysis = $this->analysisWithDocuments();
        $json = json_encode(['overview' => ['title' => 'Nabavka goriva'], 'items' => [['description' => 'Dizel', 'quantity' => '100']]]);
        $client = $this->client([
            $this->fileResponse('file_pdf'),
            $this->fileResponse('file_txt'),
            $this->sse([substr($json, 0, 20), substr($json, 20)]),
        ]);

        $result = $client->analyze($analysis);

        $this->assertSame('Nabavka goriva', $result->content['overview']['title']);
        $this->assertSame('Dizel', $result->content['items'][0]['description']);
        $this->assertSame([], $result->content['requirements']);
        $this->assertSame(150, $result->inputTokens);
        $this->assertSame(77, $result->outputTokens);

        $this->assertCount(3, $this->history);
        $this->assertStringEndsWith('/v1/files', (string) $this->history[0]['request']->getUri());

        $request = $this->history[2]['request'];
        $this->assertStringEndsWith('/v1/messages', $request->getUri()->getPath());
        $this->assertStringContainsString('server-side-fallback-2026-07-01', $request->getHeaderLine('anthropic-beta'));
        $body = json_decode((string) $request->getBody(), true);
        $this->assertSame('claude-opus-5-5', $body['model']);
        $this->assertTrue($body['stream']);
        $this->assertSame('default', $body['fallbacks']);
        $this->assertSame(['type' => 'adaptive'], $body['thinking']);
        $this->assertSame('high', $body['output_config']['effort']);
        // Šema analize ide u prompt (strogi json_schema mod je odbija kao preveliku gramatiku).
        $this->assertArrayNotHasKey('format', $body['output_config']);
        $this->assertStringContainsString('<json_schema>', end($body['messages'][0]['content'])['text']);
        $content = $body['messages'][0]['content'];
        $this->assertSame(['type' => 'file', 'file_id' => 'file_pdf'], $content[0]['source']);
        $this->assertSame('Dokument 2: Spec.docx', $content[1]['title']);
        $this->assertSame('text', $content[2]['type']);

        $this->assertSame('file_pdf', $analysis->documents()->first()->anthropic_file_id);
    }

    public function test_amendment_sends_existing_analysis_and_merges_only_differences(): void
    {
        $analysis = $this->analysisWithDocuments();
        $analysis->documents()->update(['anthropic_file_id' => 'file_existing', 'anthropic_expires_at' => now()->addDays(30)]);
        $analysis->documents()->latest('id')->first()->forceFill(['role' => 'amendment', 'original_name' => 'Izmjena.pdf'])->save();
        $previous = ['overview' => ['title' => 'Vodovod'], 'requirements' => [['title' => 'Uvez', 'category' => 'formal'], ['title' => 'Cijevi', 'category' => 'technical_specification', 'description' => 'PN 10']]];
        $analysis->forceFill(['previous_result' => $previous])->save();
        $delta = ['executive_summary' => 'Novo', 'sections' => ['requirements' => ['update' => [['id' => 'U2', 'description' => 'PN 16', 'reason' => 'Izmjena']]]], 'items' => ['replaced' => false, 'list' => []]];

        $result = $this->client([$this->sse([json_encode($delta)])])->analyze($analysis->fresh());

        $this->assertSame(['Uvez', 'Cijevi'], array_column($result->content['requirements'], 'title'));
        $this->assertSame('PN 16', $result->content['requirements'][1]['description']);
        $this->assertSame('Uslov promijenjen: Cijevi', $result->content['_revision']['changes'][0]['title']);
        $content = json_decode((string) $this->history[0]['request']->getBody(), true)['messages'][0]['content'];
        $this->assertStringContainsString('"Izmjena.pdf"', end($content)['text']);
        $this->assertStringContainsString('"id":"U2"', end($content)['text']);

        // Odgovor koji nije u dogovorenom obliku ne smije zamijeniti postojeću analizu.
        $this->expectException(TenderAiException::class);
        $this->client([$this->sse(['{"requirements":[]}'])])->analyze($analysis->fresh());
    }

    public function test_question_reuses_uploaded_files_and_caches_documents(): void
    {
        $analysis = $this->analysisWithDocuments();
        $analysis->documents()->update(['anthropic_file_id' => 'file_existing', 'anthropic_expires_at' => now()->addDays(30)]);
        $user = $analysis->user;
        $previous = TenderQuestion::create(['analysis_id' => $analysis->id, 'user_id' => $user->id, 'question' => 'Rok?', 'answer' => '15.01.2027.', 'status' => 'completed']);
        $question = TenderQuestion::create(['analysis_id' => $analysis->id, 'user_id' => $user->id, 'question' => 'Garancija?', 'status' => 'processing']);

        $client = $this->client([$this->sse(['Garancija iznosi ', '**2%**.'])]);
        $result = $client->answer($analysis, $question, [$previous]);

        $this->assertSame('Garancija iznosi **2%**.', $result->content);
        $this->assertCount(1, $this->history);
        $body = json_decode((string) $this->history[0]['request']->getBody(), true);
        $this->assertSame(['user', 'assistant', 'user'], array_column($body['messages'], 'role'));
        $this->assertSame(['type' => 'ephemeral'], $body['messages'][0]['content'][1]['cache_control']);
        $this->assertSame('Pitanje: Garancija?', $body['messages'][2]['content'][0]['text']);
        $this->assertArrayNotHasKey('format', $body['output_config']);
    }

    public function test_assessment_sends_analysis_and_company_without_documents(): void
    {
        $analysis = $this->analysisWithDocuments();
        $analysis->update(['result' => ['overview' => ['title' => 'Kanal'], 'items' => [['lot' => '1', 'category' => 'Radovi', 'description' => 'Iskop', 'quantity' => '8.396.66']]]]);
        $json = json_encode(['verdict' => 'go', 'score' => 82, 'summary' => 'OK', 'requirement_checks' => [], 'missing_documents' => [], 'strengths' => [], 'concerns' => [], 'next_steps' => []]);
        \App\Models\CompanyProfile::create(['data' => ['name' => 'Firma', 'director_id_card' => '12345ABC']]);

        $result = $this->client([$this->sse([$json])])->assess($analysis, \App\Services\Offers\CompanyContext::build());

        $this->assertSame('go', $result->content['verdict']);
        $this->assertSame(82, $result->content['score']);
        $this->assertCount(1, $this->history);
        $body = json_decode((string) $this->history[0]['request']->getBody(), true);
        $this->assertSame('integer', $body['output_config']['format']['schema']['properties']['score']['type']);
        $text = $body['messages'][0]['content'][0]['text'];
        $this->assertCount(1, $body['messages'][0]['content']);
        $this->assertStringContainsString('<analiza>', $text);
        $this->assertStringContainsString('"items_summary"', $text);
        $this->assertStringNotContainsString('Iskop', $text);
        $this->assertStringNotContainsString('12345ABC', $text);
        $this->assertStringContainsString('Današnji datum je '.now()->toDateString(), $text);
    }

    public function test_credential_source_detects_missing_key(): void
    {
        $this->assertSame('api_key', ClaudeTenderAiClient::credentialSource('sk-ant-test'));
        $envKey = getenv('ANTHROPIC_API_KEY');
        $envToken = getenv('ANTHROPIC_AUTH_TOKEN');
        if (($envKey === false || $envKey === '') && ($envToken === false || $envToken === '')) {
            $this->assertContains(ClaudeTenderAiClient::credentialSource(''), ['missing', 'profile']);
            $this->assertContains(ClaudeTenderAiClient::credentialSource(null), ['missing', 'profile']);
        }
    }

    public function test_missing_credentials_fail_before_any_request(): void
    {
        $envKey = getenv('ANTHROPIC_API_KEY');
        if (ClaudeTenderAiClient::credentialSource('') !== 'missing' || ($envKey !== false && $envKey !== '')) {
            $this->markTestSkipped('Na ovoj mašini postoje Anthropic kredencijali.');
        }
        $analysis = $this->analysisWithDocuments();
        try {
            (new ClaudeTenderAiClient(['key' => '']))->analyze($analysis);
            $this->fail('Očekivana greška not_configured');
        } catch (TenderAiException $e) {
            $this->assertSame('not_configured', $e->errorCode);
        }
        $this->assertNull($analysis->documents()->first()->anthropic_file_id);
    }

    public function test_models_without_server_fallback_do_not_send_it(): void
    {
        $analysis = $this->analysisWithDocuments();
        $analysis->documents()->update(['anthropic_file_id' => 'file_existing', 'anthropic_expires_at' => now()->addDays(30)]);
        $this->client([$this->sse(['{}'])], 'claude-haiku-5-5')->analyze($analysis);

        $request = $this->history[0]['request'];
        $body = json_decode((string) $request->getBody(), true);
        $this->assertSame('claude-haiku-5-5', $body['model']);
        $this->assertArrayNotHasKey('fallbacks', $body);
        $this->assertStringNotContainsString('server-side-fallback', $request->getHeaderLine('anthropic-beta'));
    }

    public function test_refusal_truncation_and_api_errors_are_translated(): void
    {
        $analysis = $this->analysisWithDocuments();
        $analysis->documents()->update(['anthropic_file_id' => 'file_existing', 'anthropic_expires_at' => now()->addDays(30)]);

        $cases = [
            'refused' => $this->sse([''], 'refusal'),
            'truncated' => $this->sse(['{"overview":'], 'max_tokens'),
            'invalid_output' => $this->sse(['ovo nije json']),
            'auth_failed' => new Response(401, ['Content-Type' => 'application/json'], '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}'),
            'rate_limited' => new Response(429, ['Content-Type' => 'application/json'], '{"type":"error","error":{"type":"rate_limit_error","message":"slow down"}}'),
            'bad_request' => new Response(400, ['Content-Type' => 'application/json'], '{"type":"error","error":{"type":"invalid_request_error","message":"The compiled grammar is too large, which would cause performance issues. Simplify your tool schemas or reduce the number of strict tools."}}'),
            'too_large' => new Response(400, ['Content-Type' => 'application/json'], '{"type":"error","error":{"type":"invalid_request_error","message":"prompt is too long: 1200000 tokens > 1000000 maximum"}}'),
        ];

        foreach ($cases as $expected => $response) {
            $this->history = [];
            try {
                $this->client([$response])->analyze($analysis);
                $this->fail("Očekivana greška {$expected}");
            } catch (TenderAiException $e) {
                $this->assertSame($expected, $e->errorCode, "Slučaj {$expected}");
                // Naplaćeni su samo zahtjevi na koje je Claude odgovorio.
                $this->assertSame(in_array($expected, ['refused', 'truncated', 'invalid_output'], true), $e->paid !== null, "Trošak {$expected}");
            }
        }
    }

    public function test_unusable_paid_answer_is_logged_as_cost_and_kept(): void
    {
        $analysis = $this->analysisWithDocuments();
        $analysis->documents()->update(['anthropic_file_id' => 'file_existing', 'anthropic_expires_at' => now()->addDays(30)]);
        $analysis->forceFill(['status' => TenderAnalysis::STATUS_QUEUED])->save();

        (new \App\Jobs\AnalyzeTenderJob($analysis->id))->handle($this->client([$this->sse(['{"overview":'], 'max_tokens')]));

        $this->assertSame('truncated', $analysis->fresh()->error_code);
        $this->assertGreaterThan(0, \App\Services\TenderAi\AiUsage::total());
        $files = Storage::disk('local')->files('ai-neuspjelo');
        $this->assertSame('{"overview":', Storage::disk('local')->get($files[0]));
    }

    public function test_decode_json_object_tolerates_fences_and_surrounding_text(): void
    {
        $this->assertSame(['a' => 1], ClaudeTenderAiClient::decodeJsonObject('{"a":1}'));
        $this->assertSame(['a' => 1], ClaudeTenderAiClient::decodeJsonObject("```json\n{\"a\":1}\n```"));
        $this->assertSame(['a' => ['b' => '}']], ClaudeTenderAiClient::decodeJsonObject('Evo analize: {"a":{"b":"}"}} Kraj.'));
        // Novi red unutar teksta i zarez viška ne smiju baciti plaćenu analizu; zarez i zagrada u tekstu ostaju.
        $this->assertSame(['a' => "x\ny, ]", 'b' => [1]], ClaudeTenderAiClient::decodeJsonObject("{\"a\": \"x\ny, ]\", \"b\": [1, ], }"));
        $this->assertNull(ClaudeTenderAiClient::decodeJsonObject('ovo nije json'));
        $this->assertNull(ClaudeTenderAiClient::decodeJsonObject('[1,2]'));
    }

    public function test_pricing_uses_model_rates_cache_and_haiku_long_prompt_tier(): void
    {
        // Opus 5.5: 130.538 ulaz x $4 + 49.622 izlaz x $20 po milionu.
        $this->assertEqualsWithDelta(1.5146, ClaudePricing::cost('claude-opus-5-5', 130538, 49622), 0.0001);
        // Sonnet 5.5: keš-čitanje $0,10, upis u keš 1,25 x $2.
        $this->assertEqualsWithDelta(0.2 + 0.01 + 0.25 + 1.0, ClaudePricing::cost('claude-sonnet-5-5', 100000, 100000, 100000, 100000), 0.0001);
        // Sonnet 5.6 i Opus 5.6 imaju iste cijene kao 5.5 (ne smiju pasti na Sonnet 5 po prefiksu).
        $this->assertEqualsWithDelta(0.2 + 0.01 + 0.25 + 1.0, ClaudePricing::cost('claude-sonnet-5-6', 100000, 100000, 100000, 100000), 0.0001);
        $this->assertEqualsWithDelta(1.5146, ClaudePricing::cost('claude-opus-5-6', 130538, 49622), 0.0001);
        // Haiku 5.5: do 100K tokena $0,10/$0,50, iznad $0,50/$2,50.
        $this->assertEqualsWithDelta(0.01 + 0.005, ClaudePricing::cost('claude-haiku-5-5', 100000, 10000), 0.0001);
        $this->assertEqualsWithDelta(0.065 + 0.025, ClaudePricing::cost('claude-haiku-5-5', 130000, 10000), 0.0001);
    }

    public function test_each_task_uses_its_own_model_and_records_cost(): void
    {
        $sdk = fn (array $responses) => new Client(apiKey: 'test-key', requestOptions: [
            'transporter' => $guzzle = new GuzzleClient(['handler' => tap(HandlerStack::create(new MockHandler($responses)), fn ($s) => $s->push(Middleware::history($this->history)))]),
            'streamingTransporter' => $guzzle,
            'maxRetries' => 0,
        ]);
        $config = [
            'key' => 'test-key',
            'model' => 'claude-sonnet-5-5',
            'question_model' => 'claude-haiku-5-5',
            'draft_model' => '',
            'draft_effort' => 'low',
        ];

        $client = new ClaudeTenderAiClient($config, $sdk([]));
        $this->assertSame('claude-haiku-5-5', $client->modelFor('question'));
        $this->assertSame('claude-sonnet-5-5', $client->modelFor('draft'));
        $this->assertSame('claude-sonnet-5-5', $client->modelFor('analysis'));

        $analysis = $this->analysisWithDocuments();
        $analysis->forceFill(['status' => 'completed', 'result' => ['overview' => ['title' => 'T']]])->save();

        $this->history = [];
        $result = (new ClaudeTenderAiClient($config, $sdk([$this->sse(['Poštovani,'])])))->draft($analysis, 'clarification', '', ['profile' => []]);
        $body = json_decode((string) $this->history[0]['request']->getBody(), true);
        $this->assertSame('claude-sonnet-5-5', $body['model']);
        $this->assertSame('low', $body['output_config']['effort']);
        // Dopis se piše iz analize: nema uploada niti dokumenata u zahtjevu.
        $this->assertCount(1, $this->history);
        $this->assertSame(['text'], array_column($body['messages'][0]['content'], 'type'));
        // Cijena po modelu iz odgovora (sse vraća claude-opus-5-5): 120 ulaz, 30 keš-čitanje, 77 izlaz.
        $this->assertEqualsWithDelta(ClaudePricing::cost('claude-opus-5-5', 120, 77, 30, 0), $result->costUsd, 0.000001);
        $this->assertGreaterThan(0, $result->costUsd);
    }

    public function test_offer_check_sends_scanned_pdfs_and_builds_report(): void
    {
        $analysis = $this->analysisWithDocuments();
        $check = \App\Models\OfferCheck::create(['analysis_id' => $analysis->id, 'user_id' => $analysis->user_id, 'status' => 'processing']);
        Storage::disk('local')->put($check->storageDirectory().'/1.pdf', '%PDF-1.4 sken');
        $check->files()->create(['original_name' => 'ponuda-sken.pdf', 'path' => $check->storageDirectory().'/1.pdf', 'kind' => 'pdf', 'size' => 14]);

        $answer = json_encode([
            'summary' => 'Pregledane 2 stranice.',
            'rules' => ['numbering_required' => true, 'paraf_required' => true, 'binding' => '', 'copies' => '', 'source' => 'TD'],
            'declared_total_pages' => '',
            'pages' => [
                ['file' => 1, 'page' => 1, 'number' => '1', 'paraf' => 'yes', 'signature' => 'yes', 'stamp' => 'yes', 'document' => 'Obrazac za ponudu', 'blank' => false, 'note' => ''],
                ['file' => 1, 'page' => 2, 'number' => '', 'paraf' => 'no', 'signature' => 'no', 'stamp' => 'no', 'document' => 'Izjava', 'blank' => false, 'note' => ''],
            ],
            'documents' => [], 'issues' => [], 'consistency' => [],
        ]);
        $config = ['key' => 'test-key', 'model' => 'claude-opus-5-5', 'offer_check_model' => 'claude-sonnet-5-5', 'offer_check_effort' => 'medium'];
        $stack = HandlerStack::create(new MockHandler([$this->fileResponse('file_scan'), $this->sse(['Evo izvještaja: ', $answer])]));
        $stack->push(Middleware::history($this->history));
        $guzzle = new GuzzleClient(['handler' => $stack]);
        $sdk = new Client(apiKey: 'test-key', requestOptions: ['transporter' => $guzzle, 'streamingTransporter' => $guzzle, 'maxRetries' => 0]);

        $result = (new ClaudeTenderAiClient($config, $sdk))->checkOffer($check, ['tender' => ['naziv' => 'Vodovod']]);

        $this->assertStringEndsWith('/v1/files', (string) $this->history[0]['request']->getUri());
        $body = json_decode((string) $this->history[1]['request']->getBody(), true);
        $this->assertSame('claude-sonnet-5-5', $body['model']);
        $this->assertSame('medium', $body['output_config']['effort']);
        $content = $body['messages'][0]['content'];
        $this->assertSame(['type' => 'file', 'file_id' => 'file_scan'], $content[0]['source']);
        $this->assertSame('Skenirana ponuda, dokument 1: ponuda-sken.pdf', $content[0]['title']);
        $this->assertStringContainsString('Vodovod', $content[1]['text']);
        $this->assertStringContainsString('<json_schema>', $content[1]['text']);
        $this->assertSame('file_scan', $check->files()->first()->anthropic_file_id);

        $this->assertSame('critical', $result->content['verdict']);
        $this->assertSame(2, $result->content['pages_total']);
        $this->assertSame(1, $result->content['counts']['pages_without_paraf']);
        $this->assertGreaterThan(0, $result->costUsd);
    }

}
