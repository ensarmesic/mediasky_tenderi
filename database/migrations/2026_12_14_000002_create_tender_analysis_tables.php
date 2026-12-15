<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('tender_analyses', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();
            $t->string('title', 255);
            // queued | processing | completed | failed
            $t->string('status', 20)->default('queued')->index();
            $t->string('error_code', 60)->nullable();
            $t->text('error_message')->nullable();
            $t->longText('result')->nullable();
            // Napredak korisnika po checklisti: {"requirements.3": {"done": true, "note": "..."}}
            $t->longText('progress')->nullable();
            $t->date('submission_deadline')->nullable()->index();
            $t->string('model', 80)->nullable();
            $t->unsignedInteger('input_tokens')->default(0);
            $t->unsignedInteger('output_tokens')->default(0);
            $t->timestamp('started_at')->nullable();
            $t->timestamp('completed_at')->nullable();
            $t->timestamps();
            $t->index(['user_id', 'created_at']);
        });

        Schema::create('tender_documents', function (Blueprint $t) {
            $t->id();
            $t->foreignId('analysis_id')->constrained('tender_analyses')->cascadeOnDelete();
            $t->string('original_name', 255);
            $t->string('path', 500);
            // pdf | text (DOCX/XLSX/TXT se pretvaraju u tekst prije slanja)
            $t->string('kind', 10);
            $t->string('mime_type', 120);
            $t->unsignedBigInteger('size');
            $t->string('anthropic_file_id', 120)->nullable();
            $t->timestamp('anthropic_expires_at')->nullable();
            $t->timestamps();
        });

        Schema::create('tender_questions', function (Blueprint $t) {
            $t->id();
            $t->foreignId('analysis_id')->constrained('tender_analyses')->cascadeOnDelete();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();
            $t->text('question');
            $t->longText('answer')->nullable();
            // queued | processing | completed | failed
            $t->string('status', 20)->default('queued');
            $t->text('error_message')->nullable();
            $t->unsignedInteger('input_tokens')->default(0);
            $t->unsignedInteger('output_tokens')->default(0);
            $t->timestamps();
            $t->index(['analysis_id', 'id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('tender_questions');
        Schema::dropIfExists('tender_documents');
        Schema::dropIfExists('tender_analyses');
    }
};
