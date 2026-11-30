<?php
namespace Tests\Feature;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;
class ProtectedPagesTest extends TestCase {
 use RefreshDatabase;
 public function test_guests_cannot_open_protected_pages():void{$this->get('/')->assertRedirect('/login');$this->get('/index.html')->assertRedirect('/login');$this->get('/account.html')->assertRedirect('/login');}
 public function test_active_user_can_open_protected_pages():void{$u=User::create(['name'=>'User','username'=>'user','email'=>'user@test.local','password'=>'secret','is_admin'=>false,'is_active'=>true]);$this->withSession(['user_id'=>$u->id])->get('/index.html')->assertOk()->assertHeader('content-type','text/html; charset=UTF-8');$this->withSession(['user_id'=>$u->id])->get('/account.html')->assertOk()->assertHeader('content-type','text/html; charset=UTF-8');}
 public function test_inactive_user_is_redirected():void{$u=User::create(['name'=>'User','username'=>'user','email'=>'user@test.local','password'=>'secret','is_admin'=>false,'is_active'=>false]);$this->withSession(['user_id'=>$u->id])->get('/index.html')->assertRedirect('/login');}
}
