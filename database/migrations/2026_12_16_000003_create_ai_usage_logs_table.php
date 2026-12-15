<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Dnevnik AI potrošnje: jedan red po Claude zahtjevu, za tačan mjesečni trošak i budžet.
        Schema::create('ai_usage_logs', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $t->foreignId('analysis_id')->nullable()->constrained('tender_analyses')->nullOnDelete();
            $t->string('task', 30);
            $t->string('model', 80)->nullable();
            $t->unsignedInteger('input_tokens')->default(0);
            $t->unsignedInteger('output_tokens')->default(0);
            $t->decimal('cost_usd', 10, 4)->default(0);
            $t->timestamp('created_at')->useCurrent()->index();
            $t->index(['user_id', 'created_at']);
        });

        // Trošak nastao prije dnevnika (sabran na analizama) ulazi kao jedan red po analizi.
        $rows = DB::table('tender_analyses')->where('cost_usd', '>', 0)
            ->get(['id', 'user_id', 'model', 'input_tokens', 'output_tokens', 'cost_usd', 'created_at']);
        foreach ($rows as $row) {
            DB::table('ai_usage_logs')->insert([
                'user_id' => $row->user_id,
                'analysis_id' => $row->id,
                'task' => 'legacy',
                'model' => $row->model,
                'input_tokens' => $row->input_tokens,
                'output_tokens' => $row->output_tokens,
                'cost_usd' => $row->cost_usd,
                'created_at' => $row->created_at ?? now(),
            ]);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_usage_logs');
    }
};
