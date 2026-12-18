<?php

namespace App\Http\Controllers;

use App\Models\TenderAnalysis;
use App\Models\TenderQuestion;
use App\Models\User;
use App\Http\Middleware\EnsureAiBudget;
use App\Services\BackupService;
use App\Services\TenderAi\AiUsage;
use App\Services\TenderAi\ClaudeTenderAiClient;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

/** Stranica Nalog: profil i aktivnost korisnika, a za administratora korisnici i stanje sistema. */
class AccountController extends Controller
{
    public function show(Request $request)
    {
        /** @var User $user */
        $user = $request->attributes->get('user');
        $mine = TenderAnalysis::where('user_id', $user->id);

        return response()->json([
            'user' => $this->userArray($user),
            'stats' => [
                'analyses_total' => (clone $mine)->count(),
                'analyses_completed' => (clone $mine)->where('status', TenderAnalysis::STATUS_COMPLETED)->count(),
                'analyses_in_progress' => (clone $mine)->whereIn('status', [TenderAnalysis::STATUS_QUEUED, TenderAnalysis::STATUS_PROCESSING])->count(),
                'ai_cost_month' => round(AiUsage::thisMonth($user->id), 2),
                'ai_cost_total' => round(AiUsage::total(null, $user->id), 2),
                'questions_total' => TenderQuestion::where('user_id', $user->id)->count(),
                'calculator_tenders' => $this->calculatorTenders($user->id),
            ],
            'recent' => (clone $mine)->latest('id')->limit(5)->get()->map(fn (TenderAnalysis $a) => [
                'id' => $a->id,
                'title' => $a->title,
                'status' => $a->status,
                'submission_deadline' => $a->submission_deadline?->format('Y-m-d'),
                'created_at' => $a->created_at?->toIso8601String(),
            ]),
        ]);
    }

    public function saveProfile(Request $request)
    {
        $data = Validator::make($request->all(), ['name' => 'required|string|max:120'], [
            'name.required' => 'Upišite ime i prezime.',
        ])->validate();
        /** @var User $user */
        $user = $request->attributes->get('user');
        $user->forceFill(['name' => trim($data['name'])])->save();

        return response()->json(['ok' => true, 'user' => $this->userArray($user)]);
    }

    /** Aktivni korisnici za dodjelu zaduženja. */
    public function team()
    {
        return response()->json(['users' => User::where('is_active', true)->orderBy('name')->get()->map(fn (User $u) => [
            'id' => $u->id,
            'name' => trim((string) $u->name) !== '' ? $u->name : $u->username,
            'initials' => mb_strtoupper(mb_substr(trim((string) $u->name) ?: $u->username, 0, 1)),
        ])]);
    }

    /** Otvorena zaduženja prijavljenog korisnika kroz sve tendere, po roku. */
    public function myTasks(Request $request)
    {
        /** @var User $user */
        $user = $request->attributes->get('user');
        $tasks = [];
        TenderAnalysis::where('status', TenderAnalysis::STATUS_COMPLETED)
            ->where('progress', 'like', '%"assignee_id":'.$user->id.'%')
            ->get()
            ->each(function (TenderAnalysis $analysis) use (&$tasks, $user) {
                foreach ($analysis->assignments() as $task) {
                    if ($task['assignee_id'] === $user->id && !$task['done']) {
                        $tasks[] = $task;
                    }
                }
            });
        usort($tasks, fn ($a, $b) => [$a['due'] ?? '9999', $a['tender']] <=> [$b['due'] ?? '9999', $b['tender']]);

        return response()->json(['tasks' => $tasks]);
    }

    /** Lični link za kalendar (Google/Outlook); pravi se pri prvom traženju. */
    public function calendar(Request $request)
    {
        /** @var User $user */
        $user = $request->attributes->get('user');
        if (!$user->calendar_token) {
            $user->forceFill(['calendar_token' => Str::random(48)])->save();
        }

        return response()->json(['url' => url('/kalendar/'.$user->calendar_token.'.ics')]);
    }

    /** Novi link za kalendar: stari prestaje raditi (npr. ako je link podijeljen greškom). */
    public function resetCalendar(Request $request)
    {
        /** @var User $user */
        $user = $request->attributes->get('user');
        $user->forceFill(['calendar_token' => Str::random(48)])->save();

        return response()->json(['url' => url('/kalendar/'.$user->calendar_token.'.ics')]);
    }

    /** Administrator: korisnici s aktivnošću, Claude postavke i stanje reda poslova. */
    public function admin()
    {
        $analyses = TenderAnalysis::query()->selectRaw('user_id, COUNT(*) as total')->groupBy('user_id')->pluck('total', 'user_id');
        $costs = AiUsage::monthByUser();

        $users = User::orderBy('id')->get()->map(fn (User $u) => $this->userArray($u) + [
            'is_active' => (bool) $u->is_active,
            'analyses_total' => (int) ($analyses[$u->id] ?? 0),
            'ai_cost_month' => round((float) ($costs[$u->id] ?? 0), 2),
        ]);

        $config = config('services.anthropic', []);
        $tasks = [];
        foreach (['analysis' => 'Analiza dokumentacije', 'question' => 'Pitanja o tenderu', 'assessment' => 'Procjena učešća', 'draft' => 'Nacrti dopisa', 'offer_check' => 'Provjera ponude', 'opening' => 'Zapisnik o otvaranju'] as $task => $label) {
            $tasks[] = [
                'task' => $task,
                'label' => $label,
                'model' => trim((string) ($config[$task.'_model'] ?? '')) ?: (trim((string) ($config['model'] ?? '')) ?: 'claude-sonnet-5-5'),
                'effort' => $config[$task.'_effort'] ?? 'medium',
            ];
        }

        $oldestJob = DB::table('jobs')->min('created_at');

        return response()->json([
            'users' => $users,
            'max_users' => 10,
            'ai' => [
                // Samo da li je ključ podešen; vrijednost ključa se nikad ne šalje u preglednik.
                'configured' => ClaudeTenderAiClient::credentialSource($config['key'] ?? null) !== 'missing',
                'tasks' => $tasks,
                'cost_month' => round(AiUsage::thisMonth(), 2),
                'cost_total' => round(AiUsage::total(), 2),
                'budget' => EnsureAiBudget::budget(),
            ],
            'queue' => [
                'connection' => config('queue.default'),
                'pending' => DB::table('jobs')->count(),
                'oldest_pending_minutes' => $oldestJob ? (int) floor((time() - (int) $oldestJob) / 60) : null,
                'failed_24h' => DB::table('failed_jobs')->where('failed_at', '>=', now()->subDay())->count(),
            ],
        ]);
    }

    /** Administrator: ime i uloga korisnika. */
    public function updateUser(Request $request, int $id)
    {
        $data = Validator::make($request->all(), [
            'name' => 'sometimes|required|string|max:120',
            'is_admin' => 'sometimes|boolean',
            'notify_email' => 'sometimes|nullable|email:filter|max:190',
        ], ['notify_email.*' => 'E-mail adresa nije ispravna.'])->validate();
        /** @var User $admin */
        $admin = $request->attributes->get('user');
        $user = User::findOrFail($id);

        if (array_key_exists('is_admin', $data) && !$data['is_admin'] && $user->is_admin) {
            if ($user->id === $admin->id) {
                return response()->json(['error' => 'cannot_demote_self', 'message' => 'Ne možete sami sebi oduzeti administratorska prava.'], 422);
            }
            if (User::where('is_admin', true)->where('is_active', true)->where('id', '!=', $user->id)->count() === 0) {
                return response()->json(['error' => 'last_admin', 'message' => 'Mora ostati barem jedan aktivan administrator.'], 422);
            }
        }

        $user->forceFill(array_filter([
            'name' => isset($data['name']) ? trim($data['name']) : null,
            'is_admin' => $data['is_admin'] ?? null,
        ], fn ($v) => $v !== null));
        // Prazna vrijednost je namjerna: korisnik više ne dobija podsjetnike.
        if (array_key_exists('notify_email', $data)) {
            $user->forceFill(['notify_email' => $data['notify_email'] ?: null]);
        }
        $user->save();

        return response()->json(['ok' => true, 'user' => $this->userArray($user->fresh()) + ['is_active' => (bool) $user->is_active]]);
    }

    /** Administrator: postojeći backupi baze i dokumenata. */
    public function backups(BackupService $backups)
    {
        return response()->json(['items' => $backups->list()]);
    }

    /** Administrator: backup baze odmah (i dokumenata, ako se traži). */
    public function createBackup(Request $request, BackupService $backups)
    {
        try {
            $names = [$backups->database()];
            if ($request->boolean('files')) {
                $names[] = $backups->files();
            }
        } catch (\Throwable $e) {
            return response()->json(['error' => 'backup_failed', 'message' => 'Backup nije uspio: '.$e->getMessage()], 500);
        }

        return response()->json(['ok' => true, 'created' => $names, 'items' => $backups->list()]);
    }

    public function downloadBackup(string $name, BackupService $backups)
    {
        $path = $backups->path($name);
        abort_if($path === null, 404);

        return response()->download($path, $name);
    }

    private function userArray(User $user): array
    {
        $name = trim((string) $user->name);

        return [
            'id' => $user->id,
            'username' => $user->username,
            // Stari nalozi imaju ime jednako korisničkom imenu: tada ime nije upisano.
            'name' => $name !== '' && $name !== $user->username ? $name : '',
            'is_admin' => (bool) $user->is_admin,
            'notify_email' => $user->notify_email,
            'reminders_enabled' => (bool) $user->reminders_enabled,
            'created_at' => $user->created_at?->toIso8601String(),
            'last_login_at' => $user->last_login_at?->toIso8601String(),
            'previous_login_at' => $user->previous_login_at?->toIso8601String(),
        ];
    }

    private function calculatorTenders(int $userId): int
    {
        $payload = DB::table('app_state')->where('user_id', $userId)->value('payload');
        $state = $payload ? json_decode($payload, true) : null;

        return is_array($state['allTenders'] ?? null) ? count($state['allTenders']) : 0;
    }
}
