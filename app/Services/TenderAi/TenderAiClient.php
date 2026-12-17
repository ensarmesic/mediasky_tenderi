<?php

namespace App\Services\TenderAi;

use App\Models\OfferCheck;
use App\Models\TenderAnalysis;
use App\Models\TenderQuestion;

interface TenderAiClient
{
    /**
     * Analizira sve dokumente analize i vraća strukturisan rezultat.
     *
     * @throws TenderAiException
     */
    public function analyze(TenderAnalysis $analysis): TenderAiResult;

    /**
     * Odgovara na pitanje o dokumentaciji, uz prethodna pitanja kao kontekst.
     *
     * @param  list<TenderQuestion>  $history
     *
     * @throws TenderAiException
     */
    public function answer(TenderAnalysis $analysis, TenderQuestion $question, array $history): TenderAiResult;

    /**
     * Procjena da li firma ispunjava uslove i da li se isplati učestvovati.
     * Koristi rezultat analize i podatke firme (bez ponovnog slanja dokumentacije).
     *
     * @throws TenderAiException
     */
    public function assess(TenderAnalysis $analysis, array $company): TenderAiResult;

    /**
     * Nacrt dopisa (zahtjev za pojašnjenje ili žalba) na osnovu dokumentacije i analize.
     *
     * @throws TenderAiException
     */
    public function draft(TenderAnalysis $analysis, string $kind, string $instructions, array $company): TenderAiResult;

    /**
     * Završna kontrola skenirane ponude (numeracija, parafi, potpisi, pečati, kompletnost, dosljednost).
     * $context su zahtjevi tendera i podaci firme (OfferCheckSchema::context).
     *
     * @throws TenderAiException
     */
    public function checkOffer(OfferCheck $check, array $context): TenderAiResult;

    /**
     * Obrasci ugovornog organa iz TD kao šabloni s poljima (FormTemplates). Jednom po tenderu.
     *
     * @throws TenderAiException
     */
    public function extractForms(TenderAnalysis $analysis): TenderAiResult;

    /**
     * Zapisnik o otvaranju ponuda: ponuđači i cijene (OpeningRecordSchema). $company služi za prepoznavanje naše ponude.
     *
     * @throws TenderAiException
     */
    public function readOpening(TenderAnalysis $analysis, array $company): TenderAiResult;

    /** Briše dokumente analize sa Anthropic servera (ako su tamo). */
    public function forgetDocuments(TenderAnalysis $analysis): void;

    /**
     * Briše pojedinačne fajlove (npr. skenove ponude) sa Anthropic servera.
     *
     * @param  list<\App\Models\OfferCheckFile>  $files
     */
    public function forgetFiles(array $files): void;
}
