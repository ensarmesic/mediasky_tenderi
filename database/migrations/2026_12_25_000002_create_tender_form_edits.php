<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Ručne izmjene u popunjenim prilozima, po stranici PDF-a (dopisano, ispravljeno, pomjereno, obrisano),
     * i podaci s kartice "Obrasci za ponudu" (broj i datum ponude, popust, rok plaćanja).
     */
    public function up(): void
    {
        Schema::create('tender_form_edits', function (Blueprint $t) {
            $t->id();
            $t->foreignId('analysis_id')->constrained('tender_analyses')->cascadeOnDelete();
            $t->foreignId('document_id')->constrained('tender_documents')->cascadeOnDelete();
            $t->unsignedInteger('page');
            $t->longText('data');
            $t->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
            $t->unique(['document_id', 'page']);
        });
        Schema::table('tender_analyses', fn (Blueprint $t) => $t->text('offer_settings')->nullable());
    }

    public function down(): void
    {
        Schema::dropIfExists('tender_form_edits');
        Schema::table('tender_analyses', fn (Blueprint $t) => $t->dropColumn('offer_settings'));
    }
};
