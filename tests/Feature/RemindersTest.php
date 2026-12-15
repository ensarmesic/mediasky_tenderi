<?php

namespace Tests\Feature;

use App\Mail\TenderRemindersMail;
use App\Models\CompanyDocument;
use App\Models\TenderAnalysis;
use App\Models\User;
use App\Services\Offers\ReminderPlanner;
use App\Services\TenderAi\TenderAnalysisSchema;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class RemindersTest extends TestCase
{
    use RefreshDatabase;

    private function user(string $name, bool $admin = false, ?string $email = null, bool $enabled = true): User
    {
        return User::create([
            'name' => $name, 'username' => $name, 'email' => $name.'@test.local', 'password' => 'secret1',
            'is_admin' => $admin, 'is_active' => true, 'notify_email' => $email, 'reminders_enabled' => $enabled,
        ]);
    }

    private function analysis(User $user, string $pipeline = 'preparing'): TenderAnalysis
    {
        return TenderAnalysis::create([
            'user_id' => $user->id, 'title' => 'Ucjevljenje kanala', 'status' => 'completed', 'pipeline_status' => $pipeline,
            'result' => TenderAnalysisSchema::normalize(['deadlines' => [
                ['kind' => 'submission', 'label' => 'Rok za ponude', 'date_iso' => now()->addDays(3)->toDateString(), 'time' => '13:00'],
                ['kind' => 'auction', 'label' => 'E-aukcija', 'date_iso' => now()->addDay()->toDateString(), 'time' => '10:00'],
                ['kind' => 'delivery', 'label' => 'Rok izvođenja', 'date_iso' => now()->addDays(3)->toDateString()],
            ]]),
        ]);
    }

    public function test_planner_picks_deadlines_and_expiring_documents(): void
    {
        $owner = $this->user('vlasnik', false, 'vlasnik@firma.ba');
        $admin = $this->user('admin', true, 'admin@firma.ba');
        $this->user('bez', false, null);
        $this->analysis($owner);
        CompanyDocument::create(['title' => 'Uvjerenje UIO', 'type' => 'taxes_indirect', 'issued_at' => now()->subMonths(3)->addDays(7)->toDateString()]);

        $plan = (new ReminderPlanner())->plan();

        $this->assertSame(['vlasnik@firma.ba', 'admin@firma.ba'], array_values(array_column($plan, 'email')));
        $ownerEvents = $plan[$owner->id]['events'];
        $this->assertSame(['E-aukcija', 'Rok za ponude'], array_column($ownerEvents, 'label'));
        $this->assertSame([1, 3], array_column($ownerEvents, 'days'));
        $this->assertSame('Uvjerenje UIO', $plan[$admin->id]['events'][0]['title']);
        $this->assertSame(7, $plan[$admin->id]['events'][0]['days']);
    }

    public function test_derived_clarification_deadline_and_submitted_tenders(): void
    {
        $owner = $this->user('vlasnik', false, 'vlasnik@firma.ba');
        TenderAnalysis::create([
            'user_id' => $owner->id, 'title' => 'Tender', 'status' => 'completed',
            'result' => TenderAnalysisSchema::normalize(['deadlines' => [
                ['kind' => 'submission', 'date_iso' => now()->addDays(13)->toDateString()],
            ]]),
        ]);
        $events = (new ReminderPlanner())->plan()[$owner->id]['events'];
        $this->assertSame('clarification', explode(':', $events[0]['key'])[1]);
        $this->assertSame(3, $events[0]['days']);

        TenderAnalysis::query()->update(['pipeline_status' => 'submitted']);
        $this->assertSame([], (new ReminderPlanner())->plan());
    }

    public function test_command_sends_digest_once(): void
    {
        Mail::fake();
        $owner = $this->user('vlasnik', false, 'vlasnik@firma.ba');
        $this->user('iskljucen', false, 'off@firma.ba', false);
        $this->analysis($owner);

        $this->artisan('tenders:reminders')->assertSuccessful();
        Mail::assertSent(TenderRemindersMail::class, fn ($mail) => $mail->hasTo('vlasnik@firma.ba') && count($mail->events) === 2);
        Mail::assertSentCount(1);

        $this->artisan('tenders:reminders')->assertSuccessful();
        Mail::assertSentCount(1);

        $html = (new TenderRemindersMail('vlasnik', [['key' => 'x', 'type' => 'deadline', 'title' => 'Tender & Co', 'label' => 'Rok za ponude', 'date' => now()->toDateString(), 'time' => '10:00', 'days' => 0, 'url' => '/analize/1']], 'http://app.test'))->render();
        $this->assertStringContainsString('DANAS', $html);
        $this->assertStringContainsString('Tender &amp; Co', $html);
        $this->assertStringContainsString('http://app.test/analize/1', $html);
    }

    public function test_notification_settings(): void
    {
        $user = $this->user('korisnik');
        $session = $this->withSession(['user_id' => $user->id]);
        $session->putJson('/api/me/notifications', ['notify_email' => 'nije-email'])->assertStatus(422);
        $session->putJson('/api/me/notifications', ['notify_email' => 'ja@firma.ba', 'reminders_enabled' => false])
            ->assertOk()->assertJsonPath('notify_email', 'ja@firma.ba')->assertJsonPath('reminders_enabled', false);
        $session->getJson('/api/me/notifications')->assertJsonPath('notify_email', 'ja@firma.ba');
    }
}
