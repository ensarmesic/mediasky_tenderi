<?php

namespace Tests\Feature;

use App\Models\CalculatorTender;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** Svi korisnici rade na istim tenderima u kalkulatoru. */
class SharedCalculatorTest extends TestCase
{
    use RefreshDatabase;

    private function user(string $name, bool $admin = false): User
    {
        return User::create(['name' => ucfirst($name), 'username' => $name, 'email' => $name.'@test.local', 'password' => 'secret12', 'is_admin' => $admin, 'is_active' => true]);
    }

    private function body(string $price = '100', array $extra = []): array
    {
        return ['tender' => $extra + ['id' => 't-1', 'label' => 'Kanal', 'state' => [
            'tenderName' => 'Kanal', 'offerNumber' => '', 'vatRate' => '17', 'categories' => ['Radovi'], 'categoryDiscounts' => (object) [],
            'rows' => [['id' => 1, 'category' => 'Radovi', 'description' => ' Iskop ', 'unit' => 'm3', 'qty' => '10', 'price' => $price]],
        ]]];
    }

    public function test_everyone_works_on_the_same_tender_and_stale_save_is_refused(): void
    {
        $ana = $this->user('ana');
        $ivo = $this->user('ivo');

        $this->withSession(['user_id' => $ana->id])->postJson('/api/calculator/tenders', $this->body())->assertCreated()
            ->assertJsonPath('meta.version', 1)->assertJsonPath('meta.owner', 'Ana')->assertJsonPath('meta.net', 1000);

        $this->withSession(['user_id' => $ivo->id]);
        $this->getJson('/api/calculator/tenders')->assertOk()->assertJsonCount(1, 'tenders');
        $full = $this->getJson('/api/calculator/tenders/t-1')->assertOk()->assertJsonPath('tender.state.rows.0.description', ' Iskop ')->assertJsonPath('tender.state.offerNumber', '');
        $this->assertStringContainsString('"categoryDiscounts":{}', $full->getContent());
        $this->putJson('/api/calculator/tenders/t-1', ['version' => 1] + $this->body('200'))->assertOk()
            ->assertJsonPath('meta.version', 2)->assertJsonPath('meta.editor', 'Ivo')->assertJsonPath('meta.owner', 'Ana');

        // Ana još ima verziju 1: ne smije pregaziti Ivinu cijenu, nego dobija novi sadržaj za spajanje.
        $this->withSession(['user_id' => $ana->id])->putJson('/api/calculator/tenders/t-1', ['version' => 1] + $this->body('300'))
            ->assertStatus(409)->assertJsonPath('meta.version', 2)->assertJsonPath('tender.state.rows.0.price', '200');
        $this->assertSame(2000.0, CalculatorTender::first()->net);
    }

    public function test_sync_reports_changes_presence_and_deletion(): void
    {
        $ana = $this->user('ana');
        $ivo = $this->user('ivo');
        $this->withSession(['user_id' => $ana->id])->postJson('/api/calculator/tenders', $this->body());
        $stamp = $this->getJson('/api/calculator/sync?active=t-1&version=1')->assertOk()->assertJsonCount(1, 'tenders')->json('stamp');
        $this->getJson('/api/calculator/sync?active=t-1&version=1&stamp='.$stamp)->assertJsonMissingPath('tenders')->assertJsonMissingPath('active')->assertJsonPath('present', []);

        $this->withSession(['user_id' => $ivo->id])->getJson('/api/calculator/sync?active=t-1&version=1')->assertJsonPath('present', ['Ana']);
        $this->putJson('/api/calculator/tenders/t-1', ['version' => 1] + $this->body('200'))->assertOk();
        $this->withSession(['user_id' => $ana->id])->getJson('/api/calculator/sync?active=t-1&version=1&stamp='.$stamp)
            ->assertJsonPath('active.meta.version', 2)->assertJsonPath('active.tender.state.rows.0.price', '200')->assertJsonPath('present', ['Ivo'])->assertJsonPath('deleted', false);

        // Briše samo autor ili administrator; podatak ostaje u bazi.
        $this->withSession(['user_id' => $ivo->id])->deleteJson('/api/calculator/tenders/t-1')->assertForbidden();
        $this->withSession(['user_id' => $ana->id])->deleteJson('/api/calculator/tenders/t-1')->assertOk();
        $this->withSession(['user_id' => $ivo->id])->getJson('/api/calculator/sync?active=t-1&version=2')->assertJsonPath('deleted', true)->assertJsonCount(0, 'tenders');
        $this->putJson('/api/calculator/tenders/t-1', ['version' => 2] + $this->body())->assertStatus(410);
        $this->postJson('/api/calculator/tenders', $this->body())->assertStatus(410);
        $this->assertSame(1, CalculatorTender::withTrashed()->count());
    }

    public function test_history_is_kept_when_rows_are_removed_and_bad_data_is_rejected(): void
    {
        $ana = $this->user('ana');
        $this->withSession(['user_id' => $ana->id])->postJson('/api/calculator/tenders', $this->body());
        $this->putJson('/api/calculator/tenders/t-1', ['version' => 1] + $this->body('200'))->assertOk();
        $this->putJson('/api/calculator/tenders/t-1', ['version' => 2] + $this->body('300'))->assertOk();
        $this->assertSame(1, DB::table('calculator_tender_history')->count());
        $empty = $this->body();
        $empty['tender']['state']['rows'] = [];
        $this->putJson('/api/calculator/tenders/t-1', ['version' => 3] + $empty)->assertOk()->assertJsonPath('meta.rows', 0);
        $this->assertStringContainsString('"price":"300"', DB::table('calculator_tender_history')->orderByDesc('id')->value('payload'));

        $this->putJson('/api/calculator/tenders/t-1', ['version' => 4, 'tender' => ['state' => ['rows' => 'x']]])->assertStatus(422);
        $this->putJson('/api/calculator/tenders/t-1', ['version' => 4, 'tender' => ['state' => ['rows' => [['price' => ['a']]]]]])->assertStatus(422);
        $this->postJson('/api/calculator/tenders', $this->body('1', ['id' => '../x']))->assertStatus(422);
        $this->flushSession();
        $this->getJson('/api/calculator/tenders')->assertUnauthorized();
        $this->putJson('/api/calculator/tenders/t-1', [])->assertUnauthorized();
    }

    public function test_personal_lists_are_moved_to_shared_tenders(): void
    {
        $ana = $this->user('ana');
        $ivo = $this->user('ivo');
        $tender = fn (string $id, string $name, int $rows) => ['id' => $id, 'label' => $name, 'analysisId' => 7, 'lot' => '2', 'updatedAt' => '2026-12-01T10:00:00Z',
            'state' => ['tenderName' => $name, 'categories' => [], 'categoryDiscounts' => (object) [], 'rows' => array_fill(0, $rows, ['category' => 'R', 'qty' => '2', 'price' => '5'])]];
        $save = fn (User $u, array $tenders) => DB::table('app_state')->insert(['user_id' => $u->id, 'payload' => json_encode(['allTenders' => $tenders])]);
        $save($ana, [$tender('novi', 'Novi', 3), $tender('isti', 'Stari', 1), $tender('prazan', '', 0)]);
        $save($ivo, [$tender('isti', 'Ivin', 2)]);

        $migration = require database_path('migrations/2026_12_18_000002_create_shared_calculator_tenders.php');
        $migration->down();
        $migration->up();

        $this->assertSame(['Stari', 'Novi', 'Ivin'], CalculatorTender::orderBy('id')->pluck('name')->all());
        $first = CalculatorTender::where('uid', 'novi')->first();
        $this->assertSame([$ana->id, 7, '2', 3, 30.0], [$first->created_by, $first->analysis_id, $first->lot, $first->rows_count, $first->net]);
        $this->assertStringContainsString('"categoryDiscounts":{}', $first->payload);
        $this->assertSame(2, DB::table('app_state')->count());
    }

    public function test_admin_dashboard_counts_shared_tenders(): void
    {
        $admin = $this->user('sef', true);
        $this->withSession(['user_id' => $admin->id])->postJson('/api/calculator/tenders', $this->body('2'))->assertCreated();
        $this->getJson('/api/admin/dashboard')->assertOk()->assertJson(['total_tenders' => 1, 'total_tender_rows' => 1, 'total_net_amount' => 20])
            ->assertJsonPath('last_updates.0.tender', 'Kanal')->assertJsonPath('last_updates.0.username', 'Sef');
    }
}
