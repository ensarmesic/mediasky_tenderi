<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    private const TABLES = ['tender_analyses', 'tender_questions', 'tender_drafts'];

    public function up(): void
    {
        foreach (self::TABLES as $table) {
            Schema::table($table, function (Blueprint $t) {
                // Procijenjena cijena Claude zahtjeva u USD (kod analize: zbir svih zahtjeva).
                $t->decimal('cost_usd', 10, 4)->default(0);
            });
        }
    }

    public function down(): void
    {
        foreach (self::TABLES as $table) {
            Schema::table($table, function (Blueprint $t) {
                $t->dropColumn('cost_usd');
            });
        }
    }
};
