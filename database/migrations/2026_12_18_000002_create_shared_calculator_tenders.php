<?php

use App\Models\CalculatorTender;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Zajednički tenderi u kalkulatoru: jedan zapis po tenderu, na kojem rade svi korisnici.
 * Dosadašnje lične liste (app_state) se prepisuju ovamo, a same tabele ostaju kao rezerva.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('calculator_tenders', function (Blueprint $t) {
            $t->id();
            $t->string('uid', 80)->unique();
            $t->string('name', 500)->default('');
            $t->string('offer_number', 255)->default('');
            $t->unsignedBigInteger('analysis_id')->nullable()->index();
            $t->string('lot', 50)->default('');
            $t->unsignedInteger('rows_count')->default(0);
            $t->decimal('net', 18, 2)->default(0);
            $t->longText('payload');
            $t->unsignedInteger('version')->default(1);
            $t->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $t->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $t->timestamps();
            $t->softDeletes();
        });
        Schema::create('calculator_tender_history', function (Blueprint $t) {
            $t->id();
            $t->foreignId('calculator_tender_id')->constrained('calculator_tenders')->cascadeOnDelete();
            $t->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $t->unsignedInteger('version');
            $t->longText('payload');
            $t->timestamp('created_at')->nullable();
        });

        foreach (DB::table('app_state')->orderBy('user_id')->get() as $state) {
            // Bez pretvaranja u nizove, da prazni objekti ostanu objekti.
            $bundle = json_decode((string) $state->payload);
            $tenders = is_object($bundle) && is_array($bundle->allTenders ?? null) ? $bundle->allTenders : [];
            // Najnoviji su prvi u listi, a redoslijed u tabeli ide od najstarijeg.
            foreach (array_reverse($tenders) as $tender) {
                if (!is_object($tender) || !is_object($tender->state ?? null) || CalculatorTender::isBlank($tender->state)) {
                    continue;
                }
                $uid = preg_match('/^[A-Za-z0-9_-]{1,80}$/', (string) ($tender->id ?? '')) ? (string) $tender->id : 't-'.bin2hex(random_bytes(8));
                if (DB::table('calculator_tenders')->where('uid', $uid)->exists()) {
                    $uid = substr($uid, 0, 60).'-u'.$state->user_id.'-'.bin2hex(random_bytes(3));
                }
                $time = strtotime((string) ($tender->updatedAt ?? '')) ?: time();
                DB::table('calculator_tenders')->insert(CalculatorTender::columns($tender) + [
                    'uid' => $uid,
                    'version' => 1,
                    'created_by' => $state->user_id,
                    'updated_by' => $state->user_id,
                    'created_at' => date('Y-m-d H:i:s', $time),
                    'updated_at' => date('Y-m-d H:i:s', $time),
                ]);
            }
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('calculator_tender_history');
        Schema::dropIfExists('calculator_tenders');
    }
};
