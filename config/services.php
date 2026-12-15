<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'mailgun' => [
        'domain' => env('MAILGUN_DOMAIN'),
        'secret' => env('MAILGUN_SECRET'),
        'endpoint' => env('MAILGUN_ENDPOINT', 'api.mailgun.net'),
        'scheme' => 'https',
    ],

    'postmark' => [
        'token' => env('POSTMARK_TOKEN'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    // Claude (Anthropic API) za analizu tenderske dokumentacije.
    // Bez ANTHROPIC_API_KEY SDK koristi prijavu iz `ant auth login`, ako postoji.
    'anthropic' => [
        'key' => env('ANTHROPIC_API_KEY'),
        'model' => env('ANTHROPIC_MODEL', 'claude-opus-5-5'),
        'analysis_effort' => env('ANTHROPIC_ANALYSIS_EFFORT', 'high'),
        'question_effort' => env('ANTHROPIC_QUESTION_EFFORT', 'medium'),
        'analysis_max_tokens' => (int) env('ANTHROPIC_ANALYSIS_MAX_TOKENS', 64000),
        'question_max_tokens' => (int) env('ANTHROPIC_QUESTION_MAX_TOKENS', 16000),
        // Koliko dugo Anthropic čuva uploadovane dokumente (sekunde, 1h - 90 dana).
        'file_ttl' => (int) env('ANTHROPIC_FILE_TTL', 7776000),
    ],

];
