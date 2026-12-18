<?php

namespace App\Services\TenderAi;

use RuntimeException;

/** Greška AI analize s kodom i porukom koja se može prikazati korisniku. */
class TenderAiException extends RuntimeException
{
    private const MESSAGES = [
        'not_configured' => 'Claude nije podešen: administrator treba upisati ANTHROPIC_API_KEY u .env datoteku.',
        'auth_failed' => 'Anthropic API ključ nije ispravan ili nema pristup modelu.',
        'rate_limited' => 'Dostignut je limit zahtjeva prema Claude servisu. Pokušajte ponovo za nekoliko minuta.',
        'overloaded' => 'Claude servis je trenutno preopterećen. Pokušajte ponovo za nekoliko minuta.',
        'too_large' => 'Dokumentacija je prevelika za jednu analizu (najviše 600 PDF stranica). Uklonite priloge koji nisu bitni i pokušajte ponovo.',
        'bad_request' => 'Claude nije mogao obraditi dokumente. Provjerite da PDF nije zaštićen lozinkom ili oštećen.',
        'billing' => 'Anthropic nalog nema dovoljno kredita za analizu.',
        'refused' => 'Claude je odbio obraditi ovu dokumentaciju.',
        'truncated' => 'Odgovor je bio predugačak i prekinut je. Analizirajte manji skup dokumenata (npr. bez nacrta i kataloga).',
        'invalid_output' => 'Claude je vratio odgovor koji nije moguće pročitati. Pokrenite analizu ponovo.',
        'connection' => 'Nije moguće uspostaviti vezu s Claude servisom. Provjerite internet vezu servera.',
        'document_missing' => 'Jedan od dokumenata više ne postoji na serveru. Kreirajte novu analizu.',
        'api_error' => 'Claude servis je vratio grešku. Pokušajte ponovo.',
    ];

    /** @param  TenderAiResult|null  $paid  potrošnja zahtjeva koji je naplaćen iako odgovor nije upotrebljiv */
    public function __construct(public readonly string $errorCode, ?string $detail = null, ?\Throwable $previous = null, public readonly ?TenderAiResult $paid = null)
    {
        parent::__construct($detail ?: self::messageFor($errorCode), 0, $previous);
    }

    public static function messageFor(string $code): string
    {
        return self::MESSAGES[$code] ?? self::MESSAGES['api_error'];
    }

    public function userMessage(): string
    {
        return self::messageFor($this->errorCode);
    }
}
