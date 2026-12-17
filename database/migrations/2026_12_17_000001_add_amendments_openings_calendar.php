<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tender_documents', function (Blueprint $t) {
            // td = tenderska dokumentacija, amendment = izmjena/pojašnjenje TD, opening = zapisnik o otvaranju ponuda
            $t->string('role', 20)->default('td')->index();
        });

        Schema::table('tender_analyses', function (Blueprint $t) {
            // Izmjene TD: prethodni rezultat dok traje ponovna analiza i historija promjena
            $t->json('previous_result')->nullable();
            $t->json('revisions')->nullable();
            // Zapisnik o otvaranju ponuda: ponuđači i cijene
            $t->json('opening_record')->nullable();
            $t->string('opening_status', 20)->nullable();
            $t->text('opening_error')->nullable();
        });

        Schema::table('users', function (Blueprint $t) {
            // Lični link za kalendar (Google/Outlook); novi token poništava stari link
            $t->string('calendar_token', 64)->nullable()->unique();
        });

        Schema::table('company_references', function (Blueprint $t) {
            // Referenca nastala automatski iz dobijenog tendera
            $t->foreignId('analysis_id')->nullable()->constrained('tender_analyses')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('company_references', function (Blueprint $t) {
            $t->dropConstrainedForeignId('analysis_id');
        });
        Schema::table('users', function (Blueprint $t) {
            $t->dropUnique(['calendar_token']);
            $t->dropColumn('calendar_token');
        });
        Schema::table('tender_analyses', function (Blueprint $t) {
            $t->dropColumn(['previous_result', 'revisions', 'opening_record', 'opening_status', 'opening_error']);
        });
        Schema::table('tender_documents', function (Blueprint $t) {
            $t->dropIndex(['role']);
            $t->dropColumn('role');
        });
    }
};
