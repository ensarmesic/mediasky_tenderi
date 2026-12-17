<?php

namespace App\Http\Controllers;

use App\Models\TenderAnalysis;
use App\Models\User;
use App\Services\TenderAi\TenderAnalysisSchema;

/**
 * Kalendar (iCalendar .ics) za Google/Outlook: rokovi aktivnih tendera i lična zaduženja.
 * Pristup je preko tajnog tokena u linku (kalendari ne podržavaju prijavu); novi token poništava stari link.
 */
class CalendarController extends Controller
{
    private const ACTIVE = ['preparing', 'submitted'];

    public function feed(string $token)
    {
        abort_if(strlen($token) < 32, 404);
        $user = User::where('calendar_token', $token)->where('is_active', true)->first();
        abort_if(!$user, 404);

        $events = [];
        $analyses = TenderAnalysis::where('status', TenderAnalysis::STATUS_COMPLETED)
            ->when(!$user->is_admin, fn ($q) => $q->where(fn ($w) => $w->where('user_id', $user->id)
                ->orWhere('progress', 'like', '%"assignee_id":'.$user->id.'%')))
            ->get();
        $since = now()->subDays(30)->toDateString();

        foreach ($analyses as $analysis) {
            $link = url('/analize/'.$analysis->id);
            $mine = $user->is_admin || $analysis->user_id === $user->id;
            if ($mine && in_array($analysis->pipeline_status ?: 'preparing', self::ACTIVE, true)) {
                $result = TenderAnalysisSchema::normalize($analysis->result ?? []);
                foreach ($result['deadlines'] as $deadline) {
                    if (!TenderAnalysisSchema::isIsoDate($deadline['date_iso']) || $deadline['date_iso'] < $since) {
                        continue;
                    }
                    $events[] = [
                        'uid' => 'rok-'.$analysis->id.'-'.md5($deadline['kind'].$deadline['label']),
                        'date' => $deadline['date_iso'],
                        'time' => preg_match('/^\d{1,2}:\d{2}$/', trim($deadline['time'])) ? trim($deadline['time']) : '',
                        'summary' => ($deadline['kind'] === 'submission' ? 'ROK ZA PONUDE: ' : '').$deadline['label'].' – '.$analysis->title,
                        'description' => trim($deadline['description']."\n".$link),
                        'url' => $link,
                        'alarm' => $deadline['kind'] === 'submission',
                    ];
                }
            }
            foreach ($analysis->assignments() as $task) {
                if ($task['assignee_id'] !== $user->id || $task['done'] || !$task['due'] || $task['due'] < $since) {
                    continue;
                }
                $events[] = [
                    'uid' => 'zaduzenje-'.$analysis->id.'-'.$task['section'].'-'.$task['index'],
                    'date' => $task['due'],
                    'time' => '',
                    'summary' => 'Zaduženje: '.$task['title'].' – '.$analysis->title,
                    'description' => $link,
                    'url' => $link,
                    'alarm' => false,
                ];
            }
        }

        return response($this->ics($events), 200, [
            'Content-Type' => 'text/calendar; charset=utf-8',
            'Content-Disposition' => 'inline; filename="mediasky-tenderi.ics"',
            'Cache-Control' => 'no-store',
        ]);
    }

    private function ics(array $events): string
    {
        $host = parse_url((string) config('app.url'), PHP_URL_HOST) ?: 'mediasky-tenderi';
        $lines = [
            'BEGIN:VCALENDAR',
            'VERSION:2.0',
            'PRODID:-//MediaSky//Tenderi//BS',
            'CALSCALE:GREGORIAN',
            'METHOD:PUBLISH',
            'X-WR-CALNAME:MediaSky Tenderi',
            'X-WR-TIMEZONE:Europe/Sarajevo',
            'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
            'BEGIN:VTIMEZONE',
            'TZID:Europe/Sarajevo',
            'BEGIN:STANDARD', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'END:STANDARD',
            'BEGIN:DAYLIGHT', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'END:DAYLIGHT',
            'END:VTIMEZONE',
        ];
        $stamp = gmdate('Ymd\THis\Z');
        foreach ($events as $e) {
            $date = str_replace('-', '', $e['date']);
            $lines[] = 'BEGIN:VEVENT';
            $lines[] = 'UID:'.$e['uid'].'@'.$host;
            $lines[] = 'DTSTAMP:'.$stamp;
            if ($e['time'] !== '') {
                [$h, $m] = array_map('intval', explode(':', $e['time']));
                $start = sprintf('%sT%02d%02d00', $date, $h, $m);
                $lines[] = 'DTSTART;TZID=Europe/Sarajevo:'.$start;
                $lines[] = 'DURATION:PT30M';
            } else {
                $lines[] = 'DTSTART;VALUE=DATE:'.$date;
                $lines[] = 'DTEND;VALUE=DATE:'.date('Ymd', strtotime($e['date'].' +1 day'));
            }
            $lines[] = 'SUMMARY:'.$this->text($e['summary']);
            $lines[] = 'DESCRIPTION:'.$this->text($e['description']);
            $lines[] = 'URL:'.$e['url'];
            if ($e['alarm']) {
                $lines = array_merge($lines, ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:'.$this->text($e['summary']), 'TRIGGER:-P1D', 'END:VALARM']);
            }
            $lines[] = 'END:VEVENT';
        }
        $lines[] = 'END:VCALENDAR';

        return implode("\r\n", array_map([$this, 'fold'], $lines))."\r\n";
    }

    /** Escape po RFC 5545 (\, ;, , i novi red). */
    private function text(string $value): string
    {
        return str_replace(["\\", ';', ',', "\r\n", "\n"], ['\\\\', '\;', '\,', '\n', '\n'], trim($value));
    }

    /** Linije duže od 75 bajtova se prelamaju (nastavak počinje razmakom), bez prekidanja UTF-8 znaka. */
    private function fold(string $line): string
    {
        $out = '';
        while (strlen($line) > 75) {
            $cut = 75;
            while ($cut > 0 && (ord($line[$cut]) & 0xC0) === 0x80) {
                $cut--;
            }
            $out .= substr($line, 0, $cut)."\r\n ";
            $line = substr($line, $cut);
        }

        return $out.$line;
    }
}
