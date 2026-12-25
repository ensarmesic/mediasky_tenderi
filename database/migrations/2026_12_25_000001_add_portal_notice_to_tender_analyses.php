<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Broj i datum obavještenja s Portala javnih nabavki koje korisnik upiše sam. Ugovorni organ TD piše prije
     * objave, pa broja u dokumentaciji često nema; upisani podaci imaju prednost nad onim što je našla analiza.
     */
    public function up(): void
    {
        Schema::table('tender_analyses', function (Blueprint $t) {
            $t->string('portal_notice_number', 100)->nullable();
            $t->date('portal_notice_date')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('tender_analyses', function (Blueprint $t) {
            $t->dropColumn(['portal_notice_number', 'portal_notice_date']);
        });
    }
};
