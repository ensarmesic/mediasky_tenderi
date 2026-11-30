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

    public function home(Request $request)
    {
        return $this->activeUser($request) ? redirect('/index.html') : redirect('/login');
    }

    public function login()
    {
        return response()->file(public_path('login.html'));
    }

    public function calculator(Request $request)
    {
        if (!$this->activeUser($request)) return redirect('/login');
        return response()->file(resource_path('static/index.html'));
    }

    public function account(Request $request)
    {
        if (!$this->activeUser($request)) return redirect('/login');
        return response()->file(resource_path('static/account.html'));
    }
}
