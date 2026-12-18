<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

/** Tekstualna polja ne smiju stići kao niz: vraća urednu poruku umjesto greške 500. */
class RejectArrayText
{
    private const TEXT_FIELDS = [
        'title', 'question', 'section', 'note', 'due', 'kind', 'instructions', 'content', 'pipeline_status', 'pipeline_note',
        'username', 'password', 'name', 'notify_email', 'new_password', 'current_password', 'tender_id', 'lot',
    ];

    public function handle(Request $request, Closure $next)
    {
        foreach (self::TEXT_FIELDS as $field) {
            if (is_array($request->input($field))) {
                return response()->json(['error' => 'invalid_input', 'field' => $field, 'message' => 'Podaci nisu u ispravnom obliku.'], 422);
            }
        }

        return $next($request);
    }
}
