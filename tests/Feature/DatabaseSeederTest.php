<?php

namespace Tests\Feature;

use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class DatabaseSeederTest extends TestCase
{
    use RefreshDatabase;

    public function test_first_admin_never_gets_a_known_default_password(): void
    {
        config(['app.initial_admin' => ['username' => 'sef', 'password' => '']]);
        $this->seed(DatabaseSeeder::class);

        $admin = User::where('username', 'sef')->firstOrFail();
        $this->assertTrue((bool) $admin->is_admin);
        $this->assertFalse(Hash::check('admin123', $admin->password));
        $this->assertFalse(Hash::check('', $admin->password));
    }

    public function test_configured_password_is_used_and_existing_user_is_kept(): void
    {
        config(['app.initial_admin' => ['username' => 'sef', 'password' => 'prva-lozinka']]);
        $this->seed(DatabaseSeeder::class);
        config(['app.initial_admin.password' => 'druga-lozinka']);
        $this->seed(DatabaseSeeder::class);

        $this->assertTrue(Hash::check('prva-lozinka', User::where('username', 'sef')->sole()->password));
    }

    public function test_schedule_uses_local_time(): void
    {
        foreach ($this->app->make(Schedule::class)->events() as $event) {
            $this->assertSame('Europe/Sarajevo', (string) $event->timezone);
        }
    }
}
