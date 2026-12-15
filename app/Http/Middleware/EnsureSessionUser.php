<?php

namespace App\Http\Middleware;

use App\Models\User;
use Closure;
use Illuminate\Http\Request;

/** Propušta samo prijavljene i aktivne korisnike; korisnika stavlja u $request->attributes. */
class EnsureSessionUser
{
    public function handle(Request $request, Closure $next, ?string $role = null)
    {
        $user = User::find($request->session()->get('user_id'));
        if (!$user || !$user->is_active) {
            return response()->json(['error' => 'unauthorized'], 401);
        }
        if ($role === 'admin' && !$user->is_admin) {
            return response()->json(['error' => 'forbidden'], 403);
        }
        $request->attributes->set('user', $user);

        return $next($request);
    }
}
