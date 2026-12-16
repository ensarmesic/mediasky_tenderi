<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tender_analyses', function (Blueprint $t) {
            // Obrasci ugovornog organa izdvojeni iz TD kao šabloni s poljima za popunjavanje.
            $t->json('form_templates')->nullable();
            $t->string('forms_status', 20)->nullable();
            $t->text('forms_error')->nullable();
            $t->timestamp('forms_extracted_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('tender_analyses', function (Blueprint $t) {
            $t->dropColumn(['form_templates', 'forms_status', 'forms_error', 'forms_extracted_at']);
        });
    }
};
