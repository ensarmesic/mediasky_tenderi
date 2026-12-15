<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Podaci firme za popunjavanje obrazaca (jedan red za cijelu firmu).
        Schema::create('company_profiles', function (Blueprint $t) {
            $t->id();
            $t->longText('data');
            $t->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
        });

        // Arhiva firmenih dokumenata (uvjerenja, certifikati, potvrde) s rokovima važenja.
        Schema::create('company_documents', function (Blueprint $t) {
            $t->id();
            $t->string('title', 255);
            $t->string('type', 40)->index();
            $t->date('issued_at')->nullable();
            $t->date('valid_until')->nullable()->index();
            $t->string('path', 500)->nullable();
            $t->string('original_name', 255)->nullable();
            $t->string('mime_type', 120)->nullable();
            $t->unsignedBigInteger('size')->default(0);
            $t->text('notes')->nullable();
            $t->foreignId('uploaded_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
        });

        // Reference: izvršeni ugovori firme.
        Schema::create('company_references', function (Blueprint $t) {
            $t->id();
            $t->string('client', 255);
            $t->string('subject', 500);
            $t->string('contract_type', 20)->default('works');
            $t->decimal('value', 15, 2)->default(0);
            $t->boolean('value_includes_vat')->default(false);
            $t->date('started_at')->nullable();
            $t->date('completed_at')->nullable()->index();
            $t->string('location', 255)->nullable();
            $t->text('description')->nullable();
            $t->foreignId('document_id')->nullable()->constrained('company_documents')->nullOnDelete();
            $t->timestamps();
        });

        Schema::table('tender_analyses', function (Blueprint $t) {
            // preparing | submitted | won | lost | skipped
            $t->string('pipeline_status', 20)->default('preparing')->index();
            $t->decimal('offer_value', 15, 2)->nullable();
            $t->text('pipeline_note')->nullable();
            $t->longText('assessment')->nullable();
            $t->string('assessment_status', 20)->nullable();
            $t->text('assessment_error')->nullable();
            $t->timestamp('assessed_at')->nullable();
        });

        // Nacrti dopisa (zahtjev za pojašnjenje, žalba) koje piše Claude.
        Schema::create('tender_drafts', function (Blueprint $t) {
            $t->id();
            $t->foreignId('analysis_id')->constrained('tender_analyses')->cascadeOnDelete();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();
            $t->string('kind', 20);
            $t->text('instructions')->nullable();
            $t->longText('content')->nullable();
            $t->string('status', 20)->default('queued');
            $t->text('error_message')->nullable();
            $t->unsignedInteger('input_tokens')->default(0);
            $t->unsignedInteger('output_tokens')->default(0);
            $t->timestamps();
            $t->index(['analysis_id', 'id']);
        });

        Schema::table('users', function (Blueprint $t) {
            $t->string('notify_email', 190)->nullable();
            $t->boolean('reminders_enabled')->default(true);
        });

        // Evidencija poslanih podsjetnika, da se isti ne pošalje dva puta.
        Schema::create('tender_reminders', function (Blueprint $t) {
            $t->id();
            $t->string('key', 190)->unique();
            $t->timestamp('sent_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('tender_reminders');
        Schema::table('users', fn (Blueprint $t) => $t->dropColumn(['notify_email', 'reminders_enabled']));
        Schema::dropIfExists('tender_drafts');
        Schema::table('tender_analyses', fn (Blueprint $t) => $t->dropColumn([
            'pipeline_status', 'offer_value', 'pipeline_note', 'assessment', 'assessment_status', 'assessment_error', 'assessed_at',
        ]));
        Schema::dropIfExists('company_references');
        Schema::dropIfExists('company_documents');
        Schema::dropIfExists('company_profiles');
    }
};
