<?php

namespace Tests\Feature;

use App\Models\TenderAnalysis;
use App\Models\TenderDocument;
use App\Models\TenderFormEdit;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class OfferEditsTest extends TestCase
{
    use RefreshDatabase;

    private function user(string $name): User
    {
        return User::create(['name' => $name, 'username' => $name, 'email' => "{$name}@test.local", 'password' => 'secret12', 'is_admin' => false, 'is_active' => true]);
    }

    private function tender(User $user): array
    {
        $analysis = TenderAnalysis::create(['user_id' => $user->id, 'title' => 'Kanali', 'status' => 'completed', 'result' => ['overview' => ['title' => 'Kanali']]]);
        $document = TenderDocument::create(['analysis_id' => $analysis->id, 'original_name' => 'TD.pdf', 'path' => 'x.pdf', 'kind' => 'pdf', 'mime_type' => 'application/pdf', 'size' => 1, 'role' => 'td']);

        return [$analysis, $document];
    }

    public function test_manual_edits_stay_and_are_shared(): void
    {
        $user = $this->user('prvi');
        [$analysis, $document] = $this->tender($user);
        $url = "/api/analyses/{$analysis->id}/form-edits";
        $edits = [
            'changed' => ['100:200' => ['x' => 100, 'y' => 200, 'size' => 11, 'text' => 'Moj tekst', 'auto' => 'Automatski'], '50:60#1' => ['x' => 55, 'y' => 60, 'size' => 10, 'text' => '', 'auto' => 'DA']],
            'deleted' => ['10:20'],
            'added' => [['x' => 300.456, 'y' => 400, 'size' => 11, 'text' => 'Dodano']],
        ];
        $this->putJson("{$url}/{$document->id}/3", $edits)->assertUnauthorized();
        $this->withSession(['user_id' => $user->id])->putJson("{$url}/{$document->id}/3", $edits)->assertOk();

        // Kolega vidi isto; ispražnjeno polje ostaje prazan tekst.
        $page = $this->withSession(['user_id' => $this->user('drugi')->id])->getJson($url)->assertOk()->json("edits.{$document->id}.3");
        $this->assertSame('Moj tekst', $page['changed']['100:200']['text']);
        $this->assertSame('', $page['changed']['50:60#1']['text']);
        $this->assertSame(['10:20'], $page['deleted']);
        $this->assertSame(300.46, $page['added'][0]['x']);

        // Bez ijedne izmjene zapis nestaje.
        $this->putJson("{$url}/{$document->id}/3", ['changed' => [], 'deleted' => [], 'added' => []])->assertOk();
        $this->assertSame(0, TenderFormEdit::count());
    }

    public function test_invalid_edits_and_foreign_document_are_rejected(): void
    {
        $user = $this->user('prvi');
        [$analysis] = $this->tender($user);
        [, $other] = $this->tender($user);
        $this->withSession(['user_id' => $user->id]);
        $own = TenderDocument::where('analysis_id', $analysis->id)->first();
        $url = "/api/analyses/{$analysis->id}/form-edits";
        $this->putJson("{$url}/{$other->id}/1", ['added' => []])->assertNotFound();
        $this->putJson("{$url}/{$own->id}/1", ['deleted' => ['nije oznaka']])->assertStatus(422);
        $this->putJson("{$url}/{$own->id}/1", ['added' => [['x' => 'a', 'y' => 1, 'size' => 1, 'text' => 'x']]])->assertStatus(422);
        $this->putJson("{$url}/{$own->id}/1", ['added' => array_fill(0, 1001, ['x' => 1, 'y' => 1, 'size' => 1, 'text' => 'x'])])->assertStatus(422);
        $this->assertSame(0, TenderFormEdit::count());
    }

    public function test_deleting_the_analysis_removes_its_edits(): void
    {
        $user = $this->user('prvi');
        [$analysis, $document] = $this->tender($user);
        TenderFormEdit::create(['analysis_id' => $analysis->id, 'document_id' => $document->id, 'page' => 1, 'data' => ['added' => []]]);
        $analysis->delete();
        $this->assertSame(0, TenderFormEdit::count());
    }

    public function test_offer_card_values_stay(): void
    {
        $user = $this->user('prvi');
        [$analysis] = $this->tender($user);
        $this->withSession(['user_id' => $user->id]);
        $this->putJson("/api/analyses/{$analysis->id}/offer-settings", ['number' => ' P-7/26 ', 'date' => '2026-12-20', 'payment_days' => '45', 'discount' => '150', 'lot_discounts' => ['1' => '5', '2' => '0']])->assertOk();
        $this->getJson("/api/analyses/{$analysis->id}/forms")->assertOk()
            ->assertJsonPath('settings.number', 'P-7/26')->assertJsonPath('settings.date', '2026-12-20')
            ->assertJsonPath('settings.payment_days', '45')->assertJsonPath('settings.discount', 100)
            ->assertJsonPath('settings.lot_discounts', ['1' => 5]);
        $this->putJson("/api/analyses/{$analysis->id}/offer-settings", ['number' => '', 'date' => 'danas'])->assertOk()->assertJsonPath('settings', []);
    }
}
