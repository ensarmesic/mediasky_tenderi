<?php
namespace Tests\Feature;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;
class ProtectedPagesTest extends TestCase {
 use RefreshDatabase;
 private const PAGES = ['/dashboard', '/analize', '/analize/1', '/kalkulator', '/index.html', '/nalog', '/uputstvo', '/account.html'];
 private function user(bool $active = true): User { return User::create(['name'=>'User','username'=>'user','email'=>'user@test.local','password'=>'secret','is_admin'=>false,'is_active'=>$active]); }
 public function test_guests_cannot_open_protected_pages():void{$this->get('/')->assertRedirect('/login');foreach(self::PAGES as $page)$this->get($page)->assertRedirect('/login');$this->get('/login')->assertOk();}
 public function test_active_user_can_open_protected_pages():void{$u=$this->user();foreach(self::PAGES as $page)$this->withSession(['user_id'=>$u->id])->get($page)->assertOk()->assertHeader('content-type','text/html; charset=UTF-8');}
 public function test_logged_in_user_is_sent_to_dashboard():void{$u=$this->user();$this->withSession(['user_id'=>$u->id])->get('/')->assertRedirect('/dashboard');$this->withSession(['user_id'=>$u->id])->get('/login')->assertRedirect('/dashboard');}
 public function test_inactive_user_is_redirected():void{$u=$this->user(false);$this->withSession(['user_id'=>$u->id])->get('/index.html')->assertRedirect('/login');$this->withSession(['user_id'=>$u->id])->get('/dashboard')->assertRedirect('/login');}
 public function test_calculator_page_keeps_its_tools_inside_the_app_shell():void{$u=$this->user();$html=$this->withSession(['user_id'=>$u->id])->get('/kalkulator')->getFile()->getContent();$this->assertStringContainsString('id="tkNav"',$html);$this->assertStringContainsString('id="calcTable"',$html);$this->assertStringContainsString('id="importDialog"',$html);$this->assertStringContainsString('/js/shell.js',$html);$this->assertStringNotContainsString('auth.js',$html);}
}
