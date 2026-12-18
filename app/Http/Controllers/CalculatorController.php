<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Services\TenderImportService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Smalot\PdfParser\Parser;
use ZipArchive;

class CalculatorController extends Controller
{
    private const MAX_USERS = 10;

    /** Najmanja dužina nove lozinke (postojeće kraće lozinke i dalje rade dok se ne promijene). */
    public const MIN_PASSWORD = 8;

    private function current(Request $r): ?User
    {
        $u = User::find($r->session()->get('user_id'));

        return $u && $u->is_active ? $u : null;
    }

    private function auth(Request $r, bool $admin = false)
    {
        $u = $this->current($r);
        if (! $u) {
            return response()->json(['error' => 'unauthorized'], 401);
        } if ($admin && ! $u->is_admin) {
            return response()->json(['error' => 'forbidden'], 403);
        }

return $u;
    }

    private function errorOrUser($v): bool
    {
        return $v instanceof \Illuminate\Http\JsonResponse;
    }

    public function health()
    {
        return response()->json(['ok' => true]);
    }

    public function me(Request $r)
    {
        $u = $this->current($r);
        $n = trim((string) $u?->name);

        return response()->json(['authenticated' => (bool) $u, 'username' => $u?->username, 'name' => $u && $n !== '' && $n !== $u->username ? $n : null, 'is_admin' => (bool) ($u?->is_admin)]);
    }

    public function login(Request $r)
    {
        $d = $r->validate(['username' => 'required|string', 'password' => 'required|string']);
        $u = User::where('username', trim($d['username']))->first();
        if (! $u || ! Hash::check($d['password'], $u->password)) {
            return response()->json(['error' => 'invalid_credentials'], 401);
        }
        if (! $u->is_active) {
            return response()->json(['error' => 'account_inactive'], 403);
        }
        $r->session()->regenerate();
        $r->session()->put('user_id', $u->id);
        $u->forceFill(['previous_login_at' => $u->last_login_at, 'last_login_at' => now()])->saveQuietly();

        return response()->json(['ok' => true, 'username' => $u->username, 'is_admin' => $u->is_admin]);
    }

    public function logout(Request $r)
    {
        $r->session()->invalidate();
        $r->session()->regenerateToken();

        return response()->json(['ok' => true]);
    }

    public function changePassword(Request $r)
    {
        $u = $this->auth($r);
        if ($this->errorOrUser($u)) {
            return $u;
        }$d = $r->all();
        if (strlen((string) ($d['new_password'] ?? '')) < self::MIN_PASSWORD) {
            return response()->json(['error' => 'password_too_short'], 400);
        }if (! Hash::check((string) ($d['current_password'] ?? ''), $u->password)) {
            return response()->json(['error' => 'invalid_current_password'], 400);
        }$u->password = $d['new_password'];
        $u->save();

        return response()->json(['ok' => true]);
    }

    public function users(Request $r)
    {
        $u = $this->auth($r, true);
        if ($this->errorOrUser($u)) {
            return $u;
        }

return response()->json(['items' => User::orderBy('id')->get(['id', 'username', 'is_admin', 'is_active', 'created_at']), 'max_users' => self::MAX_USERS]);
    }

    public function createUser(Request $r)
    {
        $a = $this->auth($r, true);
        if ($this->errorOrUser($a)) {
            return $a;
        }$d = $r->all();
        $name = trim((string) ($d['username'] ?? ''));
        $pass = (string) ($d['password'] ?? '');
        if (! preg_match('/^[A-Za-z0-9_.-]{3,32}$/', $name)) {
            return response()->json(['error' => 'invalid_username_format', 'hint' => '3-32 chars: letters, numbers, dot, dash, underscore'], 400);
        }if (strlen($pass) < self::MIN_PASSWORD) {
            return response()->json(['error' => 'password_too_short'], 400);
        }if (User::count() >= self::MAX_USERS) {
            return response()->json(['error' => 'max_users_reached', 'max_users' => self::MAX_USERS], 400);
        }if (User::where('username', $name)->exists()) {
            return response()->json(['error' => 'username_exists'], 400);
        }
        $email = trim((string) ($d['notify_email'] ?? ''));
        if ($email !== '' && (strlen($email) > 190 || ! filter_var($email, FILTER_VALIDATE_EMAIL))) {
            return response()->json(['error' => 'invalid_email'], 400);
        }
        $user = User::create(['name' => mb_substr(trim((string) ($d['name'] ?? '')) ?: $name, 0, 120), 'username' => $name, 'email' => $name.'@localhost.invalid', 'password' => $pass, 'is_admin' => (bool) ($d['is_admin'] ?? false), 'is_active' => true]);
        $user->forceFill(['notify_email' => $email ?: null])->save();

        return response()->json(['ok' => true]);
    }

    public function adminChangePassword(Request $r)
    {
        $a = $this->auth($r, true);
        if ($this->errorOrUser($a)) {
            return $a;
        }$u = User::find($r->input('user_id'));
        if (! $u) {
            return response()->json(['error' => 'user_not_found'], 404);
        }$p = (string) $r->input('new_password', '');
        if (strlen($p) < self::MIN_PASSWORD) {
            return response()->json(['error' => 'password_too_short'], 400);
        }$u->password = $p;
        $u->save();

        return response()->json(['ok' => true]);
    }

    public function toggleUserActive(Request $r)
    {
        $a = $this->auth($r, true);
        if ($this->errorOrUser($a)) {
            return $a;
        }$u = User::find($r->input('user_id'));
        if (! $u) {
            return response()->json(['error' => 'user_not_found'], 404);
        }$active = (bool) $r->input('is_active', true);
        if ($u->id === $a->id && ! $active) {
            return response()->json(['error' => 'cannot_deactivate_self'], 400);
        }if ($u->is_admin && ! $active && User::where('is_admin', 1)->where('is_active', 1)->count() <= 1) {
            return response()->json(['error' => 'cannot_deactivate_last_admin'], 400);
        }$u->is_active = $active;
        $u->save();

        return response()->json(['ok' => true, 'is_active' => $active]);
    }

    public function resetUserData(Request $r)
    {
        $a = $this->auth($r, true);
        if ($this->errorOrUser($a)) {
            return $a;
        }$u = User::find($r->input('user_id'));
        if (! $u) {
            return response()->json(['error' => 'user_not_found'], 404);
        }DB::table('app_state')->where('user_id', $u->id)->delete();
        DB::table('state_history')->where('user_id', $u->id)->delete();

        return response()->json(['ok' => true]);
    }

    private function metrics($p): array
    {
        $sets = 0;
        $rows = 0;
        $net = 0;
        if (isset($p['allTenders']) && is_array($p['allTenders'])) {
            $sets = count($p['allTenders']);
            foreach ($p['allTenders'] as $t) {
                foreach (($t['state']['rows'] ?? []) as $r) {
                    $rows++;
                    $net += $this->num($r['qty'] ?? 0) * $this->num($r['price'] ?? 0);
                }
            }
        } elseif (isset($p['rows']) && is_array($p['rows'])) {
            $sets = 1;
            $rows = count($p['rows']);
            foreach ($p['rows'] as $r) {
                $net += $this->num($r['qty'] ?? 0) * $this->num($r['price'] ?? 0);
            }
        }

return compact('sets', 'rows', 'net');
    }

    private function num($v): float
    {
        $s = str_replace(' ', '', (string) $v);
        if (str_contains($s, ',')) {
            $s = str_replace(['.', ','], ['', '.'], $s);
        } elseif (substr_count($s, '.') > 1) {
            $s = str_replace('.', '', $s);
        }

return is_numeric($s) ? (float) $s : 0;
    }

    public function dashboard(Request $r)
    {
        $a = $this->auth($r, true);
        if ($this->errorOrUser($a)) {
            return $a;
        }$t = $rows = 0;
        $net = 0;
        foreach (DB::table('app_state')->pluck('payload') as $raw) {
            $m = $this->metrics(json_decode($raw, true) ?: []);
            $t += $m['sets'];
            $rows += $m['rows'];
            $net += $m['net'];
        }$last = DB::table('state_history as s')->join('users as u', 'u.id', '=', 's.user_id')->orderByDesc('s.id')->limit(15)->get(['s.id', 's.scope', 's.created_at', 'u.username']);

        return response()->json(['users_total' => User::count(), 'users_active' => User::where('is_active', 1)->count(), 'total_tenders' => $t, 'total_tender_rows' => $rows, 'total_net_amount' => round($net, 2), 'last_updates' => $last]);
    }

    public function state(Request $r)
    {
        $u = $this->auth($r);
        if ($this->errorOrUser($u)) {
            return $u;
        }$x = DB::table('app_state')->where('user_id', $u->id)->value('payload');
        if ($x === null) {
            return response()->json(['error' => 'no_state'], 404);
        }$p = json_decode($x, true);

        return $p === null ? response()->json(['error' => 'invalid_state'], 500) : response()->json($p);
    }

    public function saveState(Request $r)
    {
        $u = $this->auth($r);
        if ($this->errorOrUser($u)) {
            return $u;
        }$p = $r->json()->all();
        $old = DB::table('app_state')->where('user_id', $u->id)->value('payload');
        $op = $old ? json_decode($old, true) : null;
        $om = $this->metrics($op ?: []);
        $nm = $this->metrics($p);
        $protected = ! ($p['_allowEmptyOverwrite'] ?? false) && ($om['rows'] > 0 || $om['sets'] > 0) && $nm['rows'] === 0 && $nm['sets'] <= $om['sets'];
        $store = $protected && $op !== null ? $op : $p;
        $json = json_encode($store, JSON_UNESCAPED_UNICODE);
        DB::transaction(function () use ($u, $old, $json) {
            if ($old && $old !== $json) {
                DB::table('state_history')->insert(['user_id' => $u->id, 'scope' => 'app_state', 'payload' => $old, 'created_at' => now()]);
            }DB::table('app_state')->updateOrInsert(['user_id' => $u->id], ['payload' => $json, 'updated_at' => now()]);
            $ids = DB::table('state_history')->where('user_id', $u->id)->where('scope', 'app_state')->orderByDesc('id')->offset(200)->limit(100000)->pluck('id');
            if ($ids->isNotEmpty()) {
                DB::table('state_history')->whereIn('id', $ids)->delete();
            }
        });

        return response()->json(['ok' => true, 'protected_from_empty_overwrite' => $protected]);
    }

    public function stateHistory(Request $r)
    {
        $u = $this->auth($r);
        if ($this->errorOrUser($u)) {
            return $u;
        }if ($r->input('scope', 'app_state') !== 'app_state') {
            return response()->json(['error' => 'invalid_scope'], 400);
        }$n = max(1, min(200, (int) $r->input('limit', 20)));
        $items = DB::table('state_history')->where('user_id', $u->id)->where('scope', 'app_state')->orderByDesc('id')->limit($n)->get(['id', 'scope', 'payload', 'created_at'])->map(function ($x) {
            $x->payload = json_decode($x->payload, true);

            return $x;
        });

        return response()->json(['items' => $items]);
    }

    public function importPdf(Request $r)
    {
        $u = $this->auth($r);
        if ($this->errorOrUser($u)) {
            return $u;
        }$raw = $r->getContent();
        if (! $raw) {
            return response()->json(['error' => 'empty_pdf'], 400);
        }if (strlen($raw) > 20_000_000) {
            return response()->json(['error' => 'pdf_too_large'], 413);
        }if (! str_contains(strtolower((string) $r->header('Content-Type')), 'application/pdf')) {
            return response()->json(['error' => 'invalid_pdf_type'], 415);
        }if (! str_starts_with($raw, '%PDF-')) {
            return response()->json(['error' => 'invalid_pdf'], 400);
        }try {
            $pdf = (new Parser)->parseContent($raw);
            $text = $pdf->getText();
            if (mb_strlen(trim($text)) < 80) {
                return response()->json(['error' => 'pdf_needs_ocr'], 422);
            }$rows = (new TenderImportService)->parseTenderPdfText($text);
            if (! $rows) {
                return response()->json(['error' => 'pdf_no_rows'], 422);
            }$name = substr(basename(urldecode($r->header('X-File-Name', 'tender.pdf'))), 0, 180) ?: 'tender.pdf';

            return response()->json(['fileName' => $name, 'rows' => $rows, 'altLabels' => null, 'pageCount' => count($pdf->getPages())]);
        } catch (\Throwable $e) {
            return response()->json(['error' => 'pdf_parse_failed'], 422);
        }
    }

    private function parseTenderText(string $text): array
    {
        $rows = [];
        $cat = 'Uvezene stavke';
        $code = '';
        $desc = [];
        foreach (preg_split('/\R/u', $text) as $line) {
            $line = trim(preg_replace('/\s+/u', ' ', $line));
            if (! $line) {
                continue;
            }if (preg_match('/^[IVXLCDM]+\s+(.+?RADOVI)$/iu', $line, $m)) {
                $cat = mb_convert_case($m[1], MB_CASE_TITLE, 'UTF-8');
                $code = '';
                $desc = [];

                continue;
            }if (preg_match('/^([1-9]\d?)\.\s+(.*)$/u', $line, $m)) {
                $code = $m[1];
                $desc = [$m[2]];

                continue;
            }if (! $code) {
                continue;
            }$desc[] = $line;
            $joined = implode(' ', $desc);
            if (preg_match('/^(.*?)\s+(Pauš\.?|m1|m2|m3|kom)\s+([\d.,]+)$/iu', $joined, $m)) {
                $rows[] = $this->row($cat, $code, trim($m[1]), rtrim($m[2], '.'), $this->pdfNum($m[3]));
                $code = '';
                $desc = [];
            }
        }

return $rows;
    }

    private function row($c, $i, $d, $u, $q, $p = '0'): array
    {
        return ['category' => $c, 'itemCode' => $i, 'description' => $d, 'description2' => '', 'unit' => $u, 'qty' => $q ?: '1', 'price' => $p ?: '0', 'altPrice1' => '', 'altPrice2' => '', 'altPrice3' => '', 'altDescription' => ''];
    }

    private function pdfNum($v)
    {
        $v = str_replace(' ', '', $v);
        if (str_contains($v, ',')) {
            return str_replace(['.', ','], ['', '.'], $v);
        }$p = explode('.', $v);

        return count($p) > 2 && strlen(end($p)) === 2 ? implode('', array_slice($p, 0, -1)).'.'.end($p) : $v;
    }

    public function importXlsx(Request $r)
    {
        $u = $this->auth($r);
        if ($this->errorOrUser($u)) {
            return $u;
        }$raw = $r->getContent();
        if (! $raw) {
            return response()->json(['error' => 'empty_xlsx'], 400);
        }if (strlen($raw) > 20_000_000) {
            return response()->json(['error' => 'xlsx_too_large'], 413);
        }if (! str_starts_with($raw, 'PK')) {
            return response()->json(['error' => 'invalid_xlsx'], 400);
        }$name = substr(basename(urldecode($r->header('X-File-Name', 'import.xlsx'))), 0, 180) ?: 'import.xlsx';
        try {
            return response()->json((new TenderImportService)->parseXlsxBytes($raw, $name));
        } catch (\RuntimeException $e) {
            $code = in_array($e->getMessage(), ['xlsx_no_sheet', 'xlsx_header_missing', 'xlsx_no_rows'], true) ? 422 : 400;

            return response()->json(['error' => $e->getMessage()], $code);
        } catch (\Throwable $e) {
            return response()->json(['error' => 'invalid_xlsx'], 400);
        }
    }

    private function xlsxGrid($file): array
    {
        $z = new ZipArchive;
        if ($z->open($file) !== true) {
            throw new \RuntimeException;
        } $shared = [];
        $s = $z->getFromName('xl/sharedStrings.xml');
        if ($s) {
            $x = simplexml_load_string($s);
            foreach ($x->si as $si) {
                $parts = [];
                foreach ($si->xpath('.//t') as $t) {
                    $parts[] = (string) $t;
                }$shared[] = implode('', $parts);
            }
        }$sheet = $z->getFromName('xl/worksheets/sheet1.xml');
        if (! $sheet) {
            throw new \RuntimeException;
        }$x = simplexml_load_string($sheet);
        $grid = [];
        foreach ($x->sheetData->row as $row) {
            $cells = [];
            foreach ($row->c as $c) {
                preg_match('/[A-Z]+/', (string) $c['r'], $m);
                $col = 0;
                foreach (str_split($m[0] ?? 'A') as $ch) {
                    $col = $col * 26 + ord($ch) - 64;
                }$v = (string) $c->v;
                $cells[$col - 1] = (string) $c['t'] === 's' ? ($shared[(int) $v] ?? '') : $v;
            }if ($cells) {
                ksort($cells);
                $grid[] = $cells;
            }
        }$z->close();

        return $grid;
    }

    private function norm($s)
    {
        $s = iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', (string) $s) ?: $s;

        return trim(preg_replace('/[^a-z0-9]+/', ' ', strtolower($s)));
    }

    private function gridRows($g): array
    {
        $hi = -1;
        $heads = [];
        foreach ($g as $i => $r) {
            foreach ($r as $k => $v) {
                $heads[$k] = $this->norm($v);
            }if (in_array('opis', $heads, true)) {
                $hi = $i;
                break;
            }$heads = [];
        }if ($hi < 0) {
            return [];
        }$find = function ($aliases) use ($heads) {
            foreach ($heads as $k => $h) {
                foreach ($aliases as $a) {
                    if ($h === $a || str_contains($h, $a)) {
                        return $k;
                    }
                }
            }

return -1;
        };
        $cols = ['category' => $find(['kategorija', 'category', 'grupa']), 'itemCode' => $find(['r br', 'redni broj', 'sifra', 'broj stavke']), 'description' => $find(['opis', 'naziv stavke']), 'description2' => $find(['opis 2', 'dodatni opis']), 'unit' => $find(['jedinica mjere', 'jm', 'jedinica']), 'qty' => $find(['kolicina', 'quantity']), 'price' => $find(['jedinicna cijena', 'cijena', 'price'])];
        $out = [];
        $cat = 'Uvezene stavke';
        foreach (array_slice($g, $hi + 1) as $r) {
            $get = fn ($k) => trim((string) ($r[$cols[$k]] ?? ''));
            $d = $get('description');
            $code = $get('itemCode');
            if (! $d) {
                continue;
            }if ($cols['category'] < 0 && count(array_filter($r, fn ($v) => trim((string) $v) !== '')) === 1) {
                $cat = trim(preg_replace('/^[IVXLCDM]+\s*-\s*/i', '', (string) reset($r))) ?: $cat;

                continue;
            }$out[] = ['category' => $get('category') ?: $cat, 'itemCode' => $code, 'description' => $d, 'description2' => $get('description2'), 'unit' => $get('unit'), 'qty' => $get('qty') ?: '1', 'price' => $get('price') ?: '0', 'altPrice1' => '', 'altPrice2' => '', 'altPrice3' => '', 'altDescription' => ''];
        }

return $out;
    }
}
