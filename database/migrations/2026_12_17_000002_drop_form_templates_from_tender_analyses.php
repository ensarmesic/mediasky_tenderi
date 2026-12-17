<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Word obrasci iz TD (AI izvlačenje) su uklonjeni: prilozi se uzimaju i popunjavaju direktno iz PDF-a TD.
 */
return new class extends Migration
{
    private const COLUMNS = ['form_templates', 'forms_status', 'forms_error', 'forms_extracted_at'];

    public function up(): void
    {
        foreach (self::COLUMNS as $column) {
            if (Schema::hasColumn('tender_analyses', $column)) {
                Schema::table('tender_analyses', fn (Blueprint $t) => $t->dropColumn($column));
            }
        }
    }

    public function down(): void
    {
        Schema::table('tender_analyses', function (Blueprint $t) {
            $t->json('form_templates')->nullable();
            $t->string('forms_status', 20)->nullable();
            $t->text('forms_error')->nullable();
            $t->timestamp('forms_extracted_at')->nullable();
        });
    }
};
