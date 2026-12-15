<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $t) {
            // Posljednja i prethodna prijava: korisnik na stranici Nalog vidi kada je nalog zadnji put korišten.
            $t->timestamp('last_login_at')->nullable();
            $t->timestamp('previous_login_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $t) {
            $t->dropColumn(['last_login_at', 'previous_login_at']);
        });
    }
};
