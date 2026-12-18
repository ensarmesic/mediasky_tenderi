<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class DatabaseSeeder extends Seeder
{
    /**
     * Prvi administrator. Lozinka je CALC_APP_PASS iz .env; ako nije upisana, napravi se slučajna i ispiše jednom,
     * pa nova instalacija nikad nema poznatu zadanu lozinku. Postojeći korisnik se ne mijenja.
     */
    public function run(): void
    {
        $username = config('app.initial_admin.username') ?: 'admin';
        if (User::where('username', $username)->exists()) {
            return;
        }
        $password = (string) config('app.initial_admin.password');
        if ($password === '') {
            $password = Str::random(16);
            $this->command?->warn("Administrator: {$username}, početna lozinka: {$password} (promijenite je nakon prijave)");
        }
        User::create([
            'username' => $username,
            'name' => 'Administrator', 'email' => 'admin@localhost.invalid',
            'password' => Hash::make($password),
            'is_admin' => true, 'is_active' => true,
        ]);
    }
}
