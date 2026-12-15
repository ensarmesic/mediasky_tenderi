<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

/**
 * Sigurnosna zaglavlja za sve odgovore i zaštita API-ja od zahtjeva s drugih sajtova.
 *
 * API koristi sesijski kolačić (SameSite=Lax), a CSRF token je za api/* isključen. Zato se izmjene
 * (POST/PUT/PATCH/DELETE) koje preglednik šalje s druge domene odbijaju po zaglavljima Origin i Sec-Fetch-Site.
 */
class SecurityHeaders
{
    private const MAX_JSON_BYTES = 2_000_000;

    public function handle(Request $request, Closure $next)
    {
        if ($request->is('api/*')) {
            if (str_contains(strtolower((string) $request->header('Content-Type')), 'application/json')
                && (int) $request->server('CONTENT_LENGTH', 0) > self::MAX_JSON_BYTES) {
                return response()->json(['error' => 'payload_too_large'], 413);
            }
            if (!in_array($request->method(), ['GET', 'HEAD', 'OPTIONS'], true) && $this->isCrossSite($request)) {
                return response()->json(['error' => 'cross_site_request', 'message' => 'Zahtjev s druge stranice je odbijen.'], 403);
            }
        }

        $response = $next($request);

        $response->headers->set('X-Content-Type-Options', 'nosniff');
        $response->headers->set('X-Frame-Options', 'SAMEORIGIN');
        $response->headers->set('Referrer-Policy', 'same-origin');
        $response->headers->set('Cross-Origin-Opener-Policy', 'same-origin');
        $response->headers->set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
        if ($request->isSecure()) {
            $response->headers->set('Strict-Transport-Security', 'max-age=31536000');
        }
        if ($request->is('api/*')) {
            $response->headers->set('Cache-Control', 'no-store');
            $response->headers->set('Pragma', 'no-cache');
        }

        return $response;
    }

    private function isCrossSite(Request $request): bool
    {
        // Moderni preglednici šalju Sec-Fetch-Site; "same-origin" i "none" (direktno otvaranje) su u redu.
        $fetchSite = strtolower((string) $request->header('Sec-Fetch-Site'));
        if ($fetchSite === 'cross-site' || $fetchSite === 'same-site') {
            return true;
        }

        $origin = (string) $request->header('Origin');
        if ($origin === '' || $origin === 'null') {
            // Bez Origin zaglavlja (npr. curl ili stariji preglednik): kolačić SameSite=Lax je i dalje zaštita.
            return $origin === 'null';
        }
        $host = parse_url($origin, PHP_URL_HOST);
        $port = parse_url($origin, PHP_URL_PORT);
        $originHost = $host.($port ? ':'.$port : '');

        return strcasecmp($originHost, $request->getHttpHost()) !== 0;
    }
}
