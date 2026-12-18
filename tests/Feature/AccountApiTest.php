<?php

namespace Tests\Feature;

use App\Models\TenderAnalysis;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class AccountApiTest extends TestCase
{
    use RefreshDatabase;

    private function user(string $username, bool $admin = false, ?string $name = null): User
    {
        return User::create([
            'name' => $name ?? $username, 'username' => $username, 'email' => $username.'@test.local',
            'password' => 'secret1', 'is_admin' => $admin, 'is_active' => true,
        ]);
    }

    public function test_login_records_previous_and_last_login(): void
    {
        $user = $this->user('ana');
        $this->postJson('/api/login', ['username' => 'ana', 'password' => 'secret1'])->assertOk();
        $first = $user->fresh()->last_login_at;
        $this->assertNotNull($first);
        $this->assertNull($user->fresh()->previous_login_at);

        $this->travel(2)->hours();
        $this->postJson('/api/login', ['username' => 'ana', 'password' => 'secret1'])->assertOk();
        $this->assertEquals($first->toIso8601String(), $user->fresh()->previous_login_at->toIso8601String());
    }

    public function test_account_shows_profile_stats_and_recent_analyses(): void
    {
        $user = $this->user('ana', false, 'Ana Anić');
        $other = $this->user('ivo');
        TenderAnalysis::forceCreate(['user_id' => $user->id, 'title' => 'Vodovod', 'status' => 'completed', 'cost_usd' => 0.42]);
        TenderAnalysis::forceCreate(['user_id' => $user->id, 'title' => 'Putevi', 'status' => 'processing', 'cost_usd' => 0.08]);
        TenderAnalysis::forceCreate(['user_id' => $other->id, 'title' => 'Tuđa', 'status' => 'completed', 'cost_usd' => 5]);
        $this->calculatorTender($user, ['id' => 'a', 'state' => ['tenderName' => 'A', 'rows' => []]]);
        $this->calculatorTender($user, ['id' => 'b', 'state' => ['tenderName' => 'B', 'rows' => []]]);
        // Trošak se računa iz dnevnika AI potrošnje; zapis iz prošlog mjeseca ulazi samo u ukupno.
        DB::table('ai_usage_logs')->insert([
            ['user_id' => $user->id, 'task' => 'analysis', 'cost_usd' => 0.42, 'created_at' => now()],
            ['user_id' => $user->id, 'task' => 'question', 'cost_usd' => 0.08, 'created_at' => now()],
            ['user_id' => $user->id, 'task' => 'analysis', 'cost_usd' => 1.00, 'created_at' => now()->subMonthNoOverflow()->startOfMonth()],
            ['user_id' => $other->id, 'task' => 'analysis', 'cost_usd' => 5.00, 'created_at' => now()],
        ]);

        $this->withSession(['user_id' => $user->id])->getJson('/api/account')
            ->assertOk()
            ->assertJsonPath('user.name', 'Ana Anić')
            ->assertJsonPath('user.username', 'ana')
            ->assertJsonPath('stats.analyses_total', 2)
            ->assertJsonPath('stats.analyses_completed', 1)
            ->assertJsonPath('stats.analyses_in_progress', 1)
            ->assertJsonPath('stats.ai_cost_month', 0.5)
            ->assertJsonPath('stats.ai_cost_total', 1.5)
            ->assertJsonPath('stats.calculator_tenders', 2)
            ->assertJsonCount(2, 'recent')
            ->assertJsonPath('recent.0.title', 'Putevi')
            ->assertJsonMissingPath('user.password');

        // Stari nalog čije je ime jednako korisničkom imenu nema upisano ime.
        $this->withSession(['user_id' => $other->id])->getJson('/api/account')->assertJsonPath('user.name', '');
    }

    public function test_user_can_change_own_name_and_me_returns_it(): void
    {
        $user = $this->user('ana');
        $session = $this->withSession(['user_id' => $user->id]);
        $session->putJson('/api/account/profile', ['name' => ''])->assertStatus(422);
        $session->putJson('/api/account/profile', ['name' => '  Ana Anić  '])->assertOk()->assertJsonPath('user.name', 'Ana Anić');
        $session->getJson('/api/me')->assertJsonPath('name', 'Ana Anić')->assertJsonPath('username', 'ana');
    }

    public function test_admin_endpoints_are_admin_only_and_never_expose_the_api_key(): void
    {
        config(['services.anthropic.key' => 'sk-ant-tajni-kljuc']);
        $admin = $this->user('admin', true);
        $user = $this->user('ana');

        $this->withSession(['user_id' => $user->id])->getJson('/api/account/admin')->assertForbidden();
        $this->withSession(['user_id' => $user->id])->putJson("/api/account/users/{$admin->id}", ['is_admin' => false])->assertForbidden();

        $response = $this->withSession(['user_id' => $admin->id])->getJson('/api/account/admin')
            ->assertOk()
            ->assertJsonPath('ai.configured', true)
            ->assertJsonCount(6, 'ai.tasks')
            ->assertJsonCount(2, 'users')
            ->assertJsonStructure(['queue' => ['pending', 'failed_24h']]);
        $this->assertStringNotContainsString('sk-ant-tajni-kljuc', $response->getContent());
    }

    public function test_admin_changes_roles_but_keeps_one_admin(): void
    {
        $admin = $this->user('admin', true);
        $user = $this->user('ana');
        $session = $this->withSession(['user_id' => $admin->id]);

        $session->putJson("/api/account/users/{$user->id}", ['is_admin' => true, 'name' => 'Ana Anić'])->assertOk()
            ->assertJsonPath('user.is_admin', true)->assertJsonPath('user.name', 'Ana Anić');
        $session->putJson("/api/account/users/{$admin->id}", ['is_admin' => false])->assertStatus(422)->assertJsonPath('error', 'cannot_demote_self');

        // Ana skida prava adminu; zatim sebi ne može (zadnja aktivna administratorka).
        $this->withSession(['user_id' => $user->id])->putJson("/api/account/users/{$admin->id}", ['is_admin' => false])->assertOk();
        $admin->forceFill(['is_admin' => true, 'is_active' => false])->save();
        $this->withSession(['user_id' => $admin->id])->putJson("/api/account/users/{$user->id}", ['is_admin' => false])->assertStatus(401);
    }

    public function test_malformed_requests_get_clear_answer_instead_of_server_error(): void
    {
        $admin = $this->user('admin', true);
        $this->withSession(['user_id' => $admin->id]);

        $this->getJson('/api/analyses/99999999999999999999')->assertNotFound();
        $this->getJson('/api/analyses/abc')->assertNotFound();
        $this->getJson('/api/company/documents/99999999999999999999/file')->assertNotFound();
        $this->postJson('/api/users', ['username' => ['a'], 'password' => ['b' => 1]])->assertStatus(422)->assertJsonPath('error', 'invalid_input');
        $this->postJson('/api/analyses/1/questions', ['question' => ['a']])->assertStatus(422);
        $this->postJson('/api/login', ['username' => ['a'], 'password' => 'x'])->assertStatus(422);
    }

    public function test_admin_sets_email_for_user_reminders(): void
    {
        $admin = $this->user('admin', true);
        $user = $this->user('ana');
        $this->withSession(['user_id' => $admin->id]);

        $this->putJson("/api/account/users/{$user->id}", ['notify_email' => 'ana@firma.ba'])->assertOk()->assertJsonPath('user.notify_email', 'ana@firma.ba');
        $this->putJson("/api/account/users/{$user->id}", ['notify_email' => 'nije-mail'])->assertStatus(422);
        // Izmjena imena ili uloge ne dira e-mail, a prazna vrijednost ga briše.
        $this->putJson("/api/account/users/{$user->id}", ['name' => 'Ana Anić'])->assertOk()->assertJsonPath('user.notify_email', 'ana@firma.ba');
        $this->putJson("/api/account/users/{$user->id}", ['notify_email' => null])->assertOk()->assertJsonPath('user.notify_email', null);

        $new = ['username' => 'mujo', 'password' => 'dugacka-lozinka'];
        $this->postJson('/api/users', $new + ['notify_email' => 'nije-mail'])->assertStatus(400)->assertJsonPath('error', 'invalid_email');
        $this->postJson('/api/users', $new + ['notify_email' => 'mujo@firma.ba'])->assertOk();
        $this->assertDatabaseHas('users', ['username' => 'mujo', 'notify_email' => 'mujo@firma.ba']);
    }

    public function test_admin_can_create_user_with_full_name(): void
    {
        $admin = $this->user('admin', true);
        $this->withSession(['user_id' => $admin->id])
            ->postJson('/api/users', ['name' => 'Amra Hodžić', 'username' => 'amra', 'password' => 'lozinka1', 'is_admin' => false])
            ->assertOk();
        $this->assertSame('Amra Hodžić', User::where('username', 'amra')->value('name'));
    }

    public function test_monthly_ai_budget_blocks_new_claude_requests(): void
    {
        config(['services.anthropic.monthly_budget_usd' => 1.0]);
        $user = $this->user('ana');
        $analysis = TenderAnalysis::forceCreate(['user_id' => $user->id, 'title' => 'T', 'status' => 'completed']);
        $session = $this->withSession(['user_id' => $user->id]);

        DB::table('ai_usage_logs')->insert(['user_id' => $user->id, 'task' => 'analysis', 'cost_usd' => 0.99, 'created_at' => now()]);
        $session->postJson("/api/analyses/{$analysis->id}/questions", ['question' => ''])->assertStatus(422);

        DB::table('ai_usage_logs')->insert(['user_id' => $user->id, 'task' => 'question', 'cost_usd' => 0.02, 'created_at' => now()]);
        $session->postJson("/api/analyses/{$analysis->id}/questions", ['question' => 'Rok?'])
            ->assertStatus(429)->assertJsonPath('error', 'ai_budget_exceeded');
        // Čitanje i rad bez Claudea i dalje rade.
        $session->getJson("/api/analyses/{$analysis->id}")->assertOk();

        $admin = $this->user('admin', true);
        $this->withSession(['user_id' => $admin->id])->getJson('/api/account/admin')->assertJsonPath('ai.budget', 1);
    }

    public function test_cross_site_requests_to_api_are_rejected(): void
    {
        $user = $this->user('ana');
        $session = $this->withSession(['user_id' => $user->id]);

        $session->putJson('/api/account/profile', ['name' => 'Napad'], ['Origin' => 'https://zlonamjerno.example'])->assertStatus(403);
        $session->putJson('/api/account/profile', ['name' => 'Napad'], ['Sec-Fetch-Site' => 'cross-site'])->assertStatus(403);
        $this->assertSame('ana', $user->fresh()->name);

        $session->putJson('/api/account/profile', ['name' => 'Ana Anić'], ['Origin' => 'http://localhost', 'Sec-Fetch-Site' => 'same-origin'])->assertOk();
        // GET s druge stranice (npr. link) nije izmjena i prolazi.
        $session->getJson('/api/account', ['Sec-Fetch-Site' => 'cross-site'])->assertOk();
    }

    public function test_password_rules_for_new_passwords(): void
    {
        $admin = $this->user('admin', true);
        $this->withSession(['user_id' => $admin->id])
            ->postJson('/api/users', ['username' => 'kratka', 'password' => '1234567'])
            ->assertStatus(400)->assertJsonPath('error', 'password_too_short');
    }
}
