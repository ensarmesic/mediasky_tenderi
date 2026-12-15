<?php

namespace App\Services\Offers;

use App\Models\CompanyDocument;
use App\Models\TenderAnalysis;
use App\Models\User;
use App\Services\TenderAi\TenderAnalysisSchema;
use Illuminate\Support\Carbon;

/**
 * Određuje koje podsjetnike treba poslati danas: rokovi iz analiza i dokumenti iz arhive koji ističu.
 * Rezultat je grupisan po primaocu, tako da svaki korisnik dobije jedan zbirni e-mail.
 */
final class ReminderPlanner
{
    /** Koliko dana prije roka se šalje podsjetnik, po vrsti roka. */
    public const OFFSETS = [
        'submission' => [7, 3, 1, 0],
        'clarification' => [3, 1, 0],
        'site_visit' => [2, 0],
        'auction' => [1, 0],
        'appeal' => [2, 0],
    ];

    public const DOCUMENT_OFFSETS = [14, 7, 0];

    private const KIND_LABELS = [
        'submission' => 'Rok za predaju ponuda',
        'clarification' => 'Rok za zahtjev za pojašnjenje',
        'site_visit' => 'Obilazak lokacije',
        'auction' => 'E-aukcija',
        'appeal' => 'Rok za žalbu',
    ];

    /**
     * @return array<int, array{user: User, email: string, events: list<array>}>
     */
    public function plan(?Carbon $today = null): array
    {
        $today = ($today ?? now())->copy()->startOfDay();
        $recipients = User::where('is_active', true)->where('reminders_enabled', true)->get()
            ->filter(fn (User $u) => filter_var($u->notify_email, FILTER_VALIDATE_EMAIL))
            ->keyBy('id');
        if ($recipients->isEmpty()) {
            return [];
        }

        $plan = [];
        $add = function (User $user, array $event) use (&$plan) {
            $plan[$user->id] ??= ['user' => $user, 'email' => $user->notify_email, 'events' => []];
            $plan[$user->id]['events'][] = $event;
        };

        $analyses = TenderAnalysis::where('status', TenderAnalysis::STATUS_COMPLETED)
            ->whereIn('pipeline_status', ['preparing', 'submitted'])
            ->get();
        foreach ($analyses as $analysis) {
            $owner = $recipients->get($analysis->user_id);
            if (!$owner) {
                continue;
            }
            foreach ($this->tenderEvents($analysis, $today) as $event) {
                $add($owner, $event);
            }
        }

        $admins = $recipients->filter(fn (User $u) => $u->is_admin);
        if ($admins->isNotEmpty()) {
            foreach (CompanyDocument::all() as $document) {
                $until = $document->usableUntil();
                if (!$until) {
                    continue;
                }
                $days = (int) $today->diffInDays($until->copy()->startOfDay(), false);
                if (!in_array($days, self::DOCUMENT_OFFSETS, true)) {
                    continue;
                }
                foreach ($admins as $admin) {
                    $add($admin, [
                        'key' => "d{$document->id}:{$until->toDateString()}:{$days}",
                        'type' => 'document',
                        'title' => $document->title,
                        'label' => $days === 0 ? 'Dokument danas prestaje važiti' : 'Dokument ističe',
                        'date' => $until->toDateString(),
                        'time' => '',
                        'days' => $days,
                        'url' => '/firma#dokumenti',
                    ]);
                }
            }
        }

        foreach ($plan as &$entry) {
            usort($entry['events'], fn ($a, $b) => [$a['days'], $a['date']] <=> [$b['days'], $b['date']]);
            foreach ($entry['events'] as &$event) {
                $event['key'] .= ':u'.$entry['user']->id;
            }
        }

        return $plan;
    }

    /** Rokovi jednog tendera koji danas zaslužuju podsjetnik. */
    private function tenderEvents(TenderAnalysis $analysis, Carbon $today): array
    {
        $result = TenderAnalysisSchema::normalize($analysis->result ?? []);
        $deadlines = [];
        foreach ($result['deadlines'] as $deadline) {
            if (isset(self::OFFSETS[$deadline['kind']]) && TenderAnalysisSchema::isIsoDate($deadline['date_iso'])) {
                $deadlines[] = $deadline;
            }
        }
        // Ako rok za pojašnjenje nije naveden, računa se deset dana prije roka za ponude (čl. 56 st. (1) ZJN).
        $hasClarification = (bool) array_filter($deadlines, fn ($d) => $d['kind'] === 'clarification');
        $submission = array_values(array_filter($deadlines, fn ($d) => $d['kind'] === 'submission'))[0] ?? null;
        if (!$hasClarification && $submission) {
            $deadlines[] = [
                'kind' => 'clarification',
                'label' => 'Rok za zahtjev za pojašnjenje (deset dana prije roka za ponude)',
                'date_iso' => Carbon::parse($submission['date_iso'])->subDays(10)->toDateString(),
                'time' => '',
            ];
        }

        $events = [];
        $onlyAfterSubmission = $analysis->pipeline_status === 'submitted';
        foreach ($deadlines as $deadline) {
            if ($onlyAfterSubmission && !in_array($deadline['kind'], ['auction'], true)) {
                continue;
            }
            $days = (int) $today->diffInDays(Carbon::parse($deadline['date_iso'])->startOfDay(), false);
            if (!in_array($days, self::OFFSETS[$deadline['kind']], true)) {
                continue;
            }
            $events[] = [
                'key' => "a{$analysis->id}:{$deadline['kind']}:{$deadline['date_iso']}:{$days}",
                'type' => 'deadline',
                'title' => $analysis->title,
                'label' => $deadline['label'] ?: self::KIND_LABELS[$deadline['kind']],
                'date' => $deadline['date_iso'],
                'time' => $deadline['time'] ?? '',
                'days' => $days,
                'url' => '/analize/'.$analysis->id.'#rokovi',
            ];
        }

        return $events;
    }
}
