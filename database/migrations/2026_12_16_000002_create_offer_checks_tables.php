<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Provjera sklopljene i skenirane ponude prije predaje (numeracija, parafi, potpisi, pečati, kompletnost).
        Schema::create('offer_checks', function (Blueprint $t) {
            $t->id();
            $t->foreignId('analysis_id')->constrained('tender_analyses')->cascadeOnDelete();
            $t->foreignId('user_id')->constrained()->cascadeOnDelete();
            $t->string('status', 20)->default('queued')->index();
            $t->text('error_message')->nullable();
            $t->string('note', 255)->nullable();
            $t->json('result')->nullable();
            $t->string('model', 80)->nullable();
            $t->unsignedInteger('input_tokens')->default(0);
            $t->unsignedInteger('output_tokens')->default(0);
            $t->decimal('cost_usd', 10, 4)->default(0);
            $t->timestamp('started_at')->nullable();
            $t->timestamp('completed_at')->nullable();
            $t->timestamps();
            $t->index(['analysis_id', 'created_at']);
        });

        Schema::create('offer_check_files', function (Blueprint $t) {
            $t->id();
            $t->foreignId('check_id')->constrained('offer_checks')->cascadeOnDelete();
            $t->string('original_name');
            $t->string('path');
            $t->string('kind', 10)->default('pdf');
            $t->string('mime_type', 120)->nullable();
            $t->unsignedBigInteger('size')->default(0);
            $t->unsignedInteger('page_count')->nullable();
            $t->string('anthropic_file_id')->nullable();
            $t->timestamp('anthropic_expires_at')->nullable();
            $t->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('offer_check_files');
        Schema::dropIfExists('offer_checks');
    }
};
