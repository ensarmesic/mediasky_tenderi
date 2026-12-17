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
        // Model po zadatku: najjeftiniji koji zadatak radi dobro. ANTHROPIC_MODEL je zajednička
        // zamjena za sve zadatke koji nemaju svoju postavku.
        'model' => env('ANTHROPIC_MODEL', 'claude-sonnet-5-5'),
        'analysis_model' => env('ANTHROPIC_ANALYSIS_MODEL', 'claude-sonnet-5-5'),
        'question_model' => env('ANTHROPIC_QUESTION_MODEL', 'claude-haiku-5-5'),
        'assessment_model' => env('ANTHROPIC_ASSESSMENT_MODEL', 'claude-haiku-5-5'),
        'draft_model' => env('ANTHROPIC_DRAFT_MODEL', 'claude-sonnet-5-5'),
        // Effort: low / medium / high. Niži effort = manje "razmišljanja" = manje izlaznih tokena.
        'analysis_effort' => env('ANTHROPIC_ANALYSIS_EFFORT', 'medium'),
        'question_effort' => env('ANTHROPIC_QUESTION_EFFORT', 'low'),
        'assessment_effort' => env('ANTHROPIC_ASSESSMENT_EFFORT', 'medium'),
        'draft_effort' => env('ANTHROPIC_DRAFT_EFFORT', 'low'),
        // Provjera skenirane ponude: skenovi su slike, Sonnet ih čita pouzdano i upola je jeftiniji od Opusa.
        'offer_check_model' => env('ANTHROPIC_OFFER_CHECK_MODEL', 'claude-sonnet-5-5'),
        'offer_check_effort' => env('ANTHROPIC_OFFER_CHECK_EFFORT', 'medium'),
        'offer_check_max_tokens' => (int) env('ANTHROPIC_OFFER_CHECK_MAX_TOKENS', 64000),
        // Izdvajanje obrazaca iz TD (prepisivanje teksta): Sonnet s niskim effortom je dovoljan.
        // Model i effort trebaju biti isti kao za analizu: tada izdvajanje čita dokumentaciju iz keša analize.
        'forms_model' => env('ANTHROPIC_FORMS_MODEL', env('ANTHROPIC_ANALYSIS_MODEL', 'claude-sonnet-5-5')),
        'forms_effort' => env('ANTHROPIC_FORMS_EFFORT', env('ANTHROPIC_ANALYSIS_EFFORT', 'medium')),
        // Obrasci iz TD se izdvajaju automatski odmah nakon analize.
        'auto_forms' => filter_var(env('ANTHROPIC_AUTO_FORMS', true), FILTER_VALIDATE_BOOL),
        'forms_max_tokens' => (int) env('ANTHROPIC_FORMS_MAX_TOKENS', 32000),
        // Zapisnik o otvaranju ponuda (nekoliko stranica, prepisivanje tabele)
        'opening_model' => env('ANTHROPIC_OPENING_MODEL', 'claude-sonnet-5-5'),
        'opening_effort' => env('ANTHROPIC_OPENING_EFFORT', 'low'),
        // Mjesečni AI budžet u USD; kad se dostigne, novi Claude zahtjevi se odbijaju (0 = bez ograničenja).
        'monthly_budget_usd' => (float) env('ANTHROPIC_MONTHLY_BUDGET_USD', 0),
        'analysis_max_tokens' => (int) env('ANTHROPIC_ANALYSIS_MAX_TOKENS', 64000),
        'question_max_tokens' => (int) env('ANTHROPIC_QUESTION_MAX_TOKENS', 16000),
        // Koliko dugo Anthropic čuva uploadovane dokumente (sekunde, 1h - 90 dana).
        'file_ttl' => (int) env('ANTHROPIC_FILE_TTL', 7776000),
    ],

];
