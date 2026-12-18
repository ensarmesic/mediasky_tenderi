<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Usklađuje bazu sa sadašnjom aplikacijom:
 *  - uklanja tabele napuštenog modula nabavke (materijali, dobavljači, planovi), u kojima su bili samo demo podaci;
 *  - dodaje indekse na veze po kojima se podaci učitavaju. MySQL ih pravi sam uz strani ključ, SQLite ne.
 */
return new class extends Migration
{
    /** Zavisne tabele prije onih na koje pokazuju. */
    private const UNUSED = [
        'supplier_offer_attachments', 'procurement_plan_items', 'procurement_plans', 'material_price_history',
        'material_supplier_prices', 'materials', 'suppliers', 'material_categories',
    ];

    private const RELATIONS = [
        'tender_documents' => 'analysis_id',
        'offer_check_files' => 'check_id',
        'company_references' => 'analysis_id',
        'ai_usage_logs' => 'analysis_id',
    ];

    public function up(): void
    {
        foreach (self::UNUSED as $table) {
            Schema::dropIfExists($table);
        }
        DB::table('migrations')->where('migration', '2026_11_30_000001_create_procurement_tables')->delete();

        if (DB::getDriverName() === 'sqlite') {
            foreach (self::RELATIONS as $table => $column) {
                Schema::table($table, fn (Blueprint $t) => $t->index($column));
            }
        }
    }

    /** Tabele nabavke se ne vraćaju (kod ih ne koristi); podaci su u backupu napravljenom prije migracije. */
    public function down(): void
    {
        if (DB::getDriverName() === 'sqlite') {
            foreach (self::RELATIONS as $table => $column) {
                Schema::table($table, fn (Blueprint $t) => $t->dropIndex([$column]));
            }
        }
    }
};
