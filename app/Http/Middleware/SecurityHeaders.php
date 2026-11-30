<?php
namespace App\Http\Middleware;
use Closure;
class SecurityHeaders { public function handle($request, Closure $next) { if($request->is('api/*')&&str_contains(strtolower((string)$request->header('Content-Type')),'application/json')&&(int)$request->server('CONTENT_LENGTH',0)>2_000_000)return response()->json(['error'=>'payload_too_large'],413); $response=$next($request); $response->headers->set('X-Content-Type-Options','nosniff'); $response->headers->set('X-Frame-Options','SAMEORIGIN'); $response->headers->set('Referrer-Policy','same-origin'); $response->headers->set('Cross-Origin-Opener-Policy','same-origin'); if($request->is('api/*')){$response->headers->set('Cache-Control','no-store');$response->headers->set('Pragma','no-cache');} return $response; } }
