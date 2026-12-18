<?php

namespace App\Http\Controllers;

use App\Models\User;
use Illuminate\Http\Request;

class PageController extends Controller
{
    private function activeUser(Request $request): ?User
    {
        $user = User::find($request->session()->get('user_id'));
        if (!$user || !$user->is_active) {
            $request->session()->forget('user_id');
            return null;
        }
        return $user;
    }

    private function protectedPage(Request $request, string $file)
    {
        if (!$this->activeUser($request)) return redirect('/login');
        return response()->file(resource_path('static/'.$file), [
            'Content-Type' => 'text/html; charset=UTF-8',
            'Cache-Control' => 'no-cache, no-store, must-revalidate',
        ]);
    }

    public function home(Request $request)
    {
        return $this->activeUser($request) ? redirect('/dashboard') : redirect('/login');
    }

    public function login(Request $request)
    {
        if ($this->activeUser($request)) return redirect('/dashboard');
        return response()->file(public_path('login.html'));
    }

    public function dashboard(Request $request)
    {
        return $this->protectedPage($request, 'dashboard.html');
    }

    public function analyses(Request $request)
    {
        return $this->protectedPage($request, 'analyses.html');
    }

    public function analysis(Request $request)
    {
        return $this->protectedPage($request, 'analysis.html');
    }

    public function calculator(Request $request)
    {
        return $this->protectedPage($request, 'index.html');
    }

    public function company(Request $request)
    {
        return $this->protectedPage($request, 'company.html');
    }

    public function guide(Request $request)
    {
        return $this->protectedPage($request, 'guide.html');
    }

    public function account(Request $request)
    {
        return $this->protectedPage($request, 'account.html');
    }
}
