<?php
use App\Http\Controllers\CalculatorController;
use App\Http\Controllers\PageController;
use Illuminate\Support\Facades\Route;
Route::get('/', [PageController::class, 'home']);
Route::get('/login', [PageController::class, 'login']);
Route::get('/index.html', [PageController::class, 'calculator']);
Route::get('/account.html', [PageController::class, 'account']);
Route::prefix('api')->controller(CalculatorController::class)->group(function () {
 Route::get('/health','health'); Route::get('/me','me');
 Route::post('/login','login')->middleware('throttle:8,1'); Route::post('/logout','logout');
 Route::post('/change-password','changePassword'); Route::get('/users','users'); Route::post('/users','createUser');
 Route::get('/admin/dashboard','dashboard'); Route::post('/admin/change-user-password','adminChangePassword');
 Route::post('/admin/toggle-user-active','toggleUserActive'); Route::post('/admin/reset-user-data','resetUserData');
 Route::get('/state','state'); Route::put('/state','saveState'); Route::get('/state-history','stateHistory');
 Route::post('/import-pdf','importPdf'); Route::post('/import-xlsx','importXlsx');
});
