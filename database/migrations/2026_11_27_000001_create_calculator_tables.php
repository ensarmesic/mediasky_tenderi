<?php
use Illuminate\Database\Migrations\Migration; use Illuminate\Database\Schema\Blueprint; use Illuminate\Support\Facades\Schema;
return new class extends Migration {
 public function up(): void {
  Schema::table('users', function(Blueprint $t){$t->string('username',32)->unique()->after('id');$t->boolean('is_admin')->default(false)->index();$t->boolean('is_active')->default(true)->index();});
  Schema::create('app_state',function(Blueprint $t){$t->foreignId('user_id')->primary()->constrained()->cascadeOnDelete();$t->longText('payload');$t->timestamp('updated_at')->useCurrent()->useCurrentOnUpdate();});
  Schema::create('state_history',function(Blueprint $t){$t->id();$t->foreignId('user_id')->constrained()->cascadeOnDelete();$t->string('scope',64);$t->longText('payload');$t->timestamp('created_at')->useCurrent();$t->index(['user_id','scope','id']);});
 }
 public function down(): void {Schema::dropIfExists('state_history');Schema::dropIfExists('app_state');Schema::table('users',fn(Blueprint $t)=>$t->dropColumn(['username','is_admin','is_active']));}
};
