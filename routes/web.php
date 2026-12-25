<?php
use App\Http\Controllers\AccountController;
use App\Http\Controllers\CalculatorController;
use App\Http\Controllers\CalculatorTenderController;
use App\Http\Controllers\CalendarController;
use App\Http\Controllers\CompanyController;
use App\Http\Controllers\OfferCheckController;
use App\Http\Controllers\OfferController;
use App\Http\Controllers\OfferEditsController;
use App\Http\Controllers\PdfVersionController;
use App\Http\Controllers\PageController;
use App\Http\Controllers\SpreadsheetController;
use App\Http\Controllers\TenderAnalysisController;
use Illuminate\Support\Facades\Route;

// Brojčani ID-evi: najviše 18 cifara, da stanu u cijeli broj (veći vraćaju 404).
foreach (['id', 'documentId', 'draftId', 'checkId', 'fileId'] as $parameter) {
    Route::pattern($parameter, '[0-9]{1,18}');
}

// Stranice
Route::get('/', [PageController::class, 'home']);
Route::get('/login', [PageController::class, 'login']);
Route::get('/dashboard', [PageController::class, 'dashboard']);
Route::get('/analize', [PageController::class, 'analyses']);
Route::get('/analize/{id}', [PageController::class, 'analysis']);
Route::get('/kalkulator', [PageController::class, 'calculator']);
Route::get('/index.html', [PageController::class, 'calculator']);
Route::get('/nalog', [PageController::class, 'account']);
Route::get('/firma', [PageController::class, 'company']);
Route::get('/uputstvo', [PageController::class, 'guide']);
Route::get('/account.html', [PageController::class, 'account']);

// Kalkulator, prijava i administracija
Route::prefix('api')->controller(CalculatorController::class)->group(function () {
 Route::get('/health','health'); Route::get('/me','me');
 Route::post('/login','login')->middleware('throttle:8,1'); Route::post('/logout','logout');
 Route::post('/change-password','changePassword'); Route::get('/users','users'); Route::post('/users','createUser');
 Route::get('/admin/dashboard','dashboard'); Route::post('/admin/change-user-password','adminChangePassword');
 Route::post('/admin/toggle-user-active','toggleUserActive');
 Route::post('/import-pdf','importPdf'); Route::post('/import-xlsx','importXlsx');
});

// Claude analiza tenderske dokumentacije
Route::prefix('api')->middleware('session.user')->controller(TenderAnalysisController::class)->group(function () {
    Route::get('/overview', 'overview');
    Route::get('/analyses', 'index');
    Route::post('/analyses', 'store')->middleware(['throttle:10,1', 'ai.budget']);
    Route::get('/analyses/{id}', 'show');
    Route::patch('/analyses/{id}', 'update');
    Route::delete('/analyses/{id}', 'destroy');
    Route::post('/analyses/{id}/opening', 'storeOpening')->middleware(['throttle:6,1', 'ai.budget']);
    Route::delete('/analyses/{id}/opening', 'destroyOpening');
    Route::get('/competitors', 'competitors');
    Route::post('/analyses/{id}/amendments', 'amend')->middleware(['throttle:6,1', 'ai.budget']);
    Route::post('/analyses/{id}/retry', 'retry')->middleware(['throttle:10,1', 'ai.budget']);
    Route::put('/analyses/{id}/progress', 'updateProgress');
    Route::get('/analyses/{id}/questions', 'questions');
    Route::post('/analyses/{id}/questions', 'ask')->middleware(['throttle:20,1', 'ai.budget']);
    Route::get('/analyses/{id}/documents/{documentId}', 'document');
    Route::get('/analyses/{id}/calculator-import', 'calculatorImport');
    Route::post('/analyses/{id}/assessment', 'assess')->middleware(['throttle:10,1', 'ai.budget']);
    Route::put('/analyses/{id}/pipeline', 'updatePipeline');
    Route::get('/analyses/{id}/drafts', 'drafts');
    Route::post('/analyses/{id}/drafts', 'createDraft')->middleware(['throttle:10,1', 'ai.budget']);
    Route::put('/analyses/{id}/drafts/{draftId}', 'updateDraft');
    Route::delete('/analyses/{id}/drafts/{draftId}', 'destroyDraft');
    Route::get('/analyses/{id}/drafts/{draftId}/docx', 'draftDocx');
});

// Obavještenja e-mailom za prijavljenog korisnika
Route::prefix('api/me')->middleware('session.user')->controller(CompanyController::class)->group(function () {
    Route::get('/notifications', 'notifications');
    Route::put('/notifications', 'saveNotifications');
});

// Firma: zajednički podaci, arhiva dokumenata i reference. Svi čitaju, mijenja samo administrator.
Route::prefix('api/company')->middleware('session.user')->controller(CompanyController::class)->group(function () {
    Route::get('/profile', 'profile');
    Route::put('/profile', 'saveProfile')->middleware('session.user:admin');
    Route::get('/documents', 'documents');
    Route::post('/documents', 'storeDocument')->middleware('session.user:admin');
    Route::post('/documents/{id}', 'updateDocument')->middleware('session.user:admin');
    Route::delete('/documents/{id}', 'destroyDocument')->middleware('session.user:admin');
    Route::get('/documents/{id}/file', 'downloadDocument');
    Route::get('/references', 'references');
    Route::post('/references', 'saveReference')->middleware('session.user:admin');
    Route::put('/references/{id}', 'saveReference')->middleware('session.user:admin');
    Route::delete('/references/{id}', 'destroyReference')->middleware('session.user:admin');
});

// Zajednički tenderi u kalkulatoru
Route::pattern('uid', '[A-Za-z0-9_-]{1,80}');
Route::prefix('api/calculator')->middleware('session.user')->controller(CalculatorTenderController::class)->group(function () {
    Route::get('/sync', 'sync');
    Route::get('/tenders', 'index');
    Route::post('/tenders', 'store');
    Route::get('/tenders/{uid}', 'show');
    Route::put('/tenders/{uid}', 'update');
    Route::delete('/tenders/{uid}', 'destroy');
});

// Obrasci za ponudu (Word)
Route::prefix('api')->middleware('session.user')->controller(OfferController::class)->group(function () {
    Route::get('/analyses/{id}/annexes', 'annexes');
    Route::get('/analyses/{id}/fill-values', 'fillValues');
    Route::get('/analyses/{id}/forms', 'index');
    Route::put('/analyses/{id}/portal-notice', 'saveNotice');
    Route::post('/price-form', 'priceForm');
    Route::post('/price-history/suggest', 'suggestPrices');
});
// PDF verzija tenderske dokumentacije koja je ubačena kao Word
Route::prefix('api/analyses/{id}/documents/{documentId}/pdf')->middleware('session.user')->controller(PdfVersionController::class)->group(function () {
    Route::get('/', 'show');
    Route::post('/', 'store')->middleware('throttle:10,1');
});
// Ručne izmjene u popunjenim prilozima i podaci s kartice Obrasci
Route::prefix('api/analyses/{id}')->middleware('session.user')->controller(OfferEditsController::class)->group(function () {
    Route::get('/form-edits', 'index');
    Route::put('/form-edits/{documentId}/{page}', 'save')->whereNumber(['documentId', 'page']);
    Route::put('/offer-settings', 'saveSettings');
});
Route::post('/api/export-xlsx', [SpreadsheetController::class, 'exportXlsx'])->middleware('session.user');

// Nalog: profil i aktivnost; administrator upravlja korisnicima i vidi stanje sistema.
Route::prefix('api/account')->middleware('session.user')->controller(AccountController::class)->group(function () {
    Route::get('/', 'show');
    Route::put('/profile', 'saveProfile');
    Route::get('/team', 'team');
    Route::get('/tasks', 'myTasks');
    Route::get('/calendar', 'calendar');
    Route::post('/calendar/reset', 'resetCalendar');
});
Route::prefix('api/account')->middleware('session.user:admin')->controller(AccountController::class)->group(function () {
    Route::get('/admin', 'admin');
    Route::put('/users/{id}', 'updateUser');
    Route::get('/backups', 'backups');
    Route::post('/backups', 'createBackup')->middleware('throttle:6,1');
    Route::get('/backups/{name}', 'downloadBackup')->where('name', '[a-z0-9.-]+');
});

// Provjera sklopljene i skenirane ponude prije predaje.
Route::prefix('api/analyses/{id}/offer-checks')->middleware('session.user')->controller(OfferCheckController::class)->group(function () {
    Route::get('/', 'index');
    Route::post('/', 'store')->middleware(['throttle:6,1', 'ai.budget']);
    Route::get('/{checkId}', 'show');
    Route::post('/{checkId}/retry', 'retry')->middleware(['throttle:6,1', 'ai.budget']);
    Route::delete('/{checkId}', 'destroy');
    Route::get('/{checkId}/files/{fileId}', 'file');
});

// Kalendar (Google/Outlook) preko tajnog linka; bez prijave jer kalendari ne podržavaju sesiju.
Route::get('/kalendar/{token}.ics', [CalendarController::class, 'feed'])->where('token', '[A-Za-z0-9]{32,64}')->middleware('throttle:60,1');
