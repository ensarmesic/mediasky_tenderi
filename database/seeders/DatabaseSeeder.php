<?php

namespace Database\Seeders;

// use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class DatabaseSeeder extends Seeder
{
    /**
     * Seed the application's database.
     */
    public function run(): void
    {
        User::firstOrCreate(['username' => env('CALC_APP_USER', 'admin')], [
            'name' => 'Administrator', 'email' => 'admin@localhost.invalid',
            'password' => Hash::make(env('CALC_APP_PASS', 'admin123')),
            'is_admin' => true, 'is_active' => true,
        ]);
    }
}
