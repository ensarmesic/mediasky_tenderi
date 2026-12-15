<?php

namespace App\Http\Controllers;

use App\Services\Spreadsheet\SpreadsheetMlToXlsx;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/** Izvoz iz kalkulatora: tabela pripremljena u pregledniku postaje pravi .xlsx dokument. */
class SpreadsheetController extends Controller
{
    private const MAX_BYTES = 20_000_000;

    public function exportXlsx(Request $request)
    {
        $xml = $request->getContent();
        if ($xml === '') {
            return response()->json(['error' => 'empty_export'], 400);
        }
        if (strlen($xml) > self::MAX_BYTES) {
            return response()->json(['error' => 'export_too_large'], 413);
        }

        try {
            $bytes = SpreadsheetMlToXlsx::convert($xml);
        } catch (\Throwable $e) {
            Log::warning('Izvoz u .xlsx nije uspio', ['error' => $e->getMessage()]);

            return response()->json(['error' => 'invalid_export'], 422);
        }

        $name = Str::of(urldecode((string) $request->header('X-File-Name', 'tender-kalkulacija.xlsx')))
            ->basename()->replaceMatches('/[^\pL\pN ._-]+/u', '-')->limit(150, '')->trim()->value();
        $name = preg_replace('/\.(xlsx|xls|xml)$/i', '', $name ?: 'tender-kalkulacija').'.xlsx';

        return response($bytes, 200, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition' => 'attachment; filename="'.addslashes($name).'"',
            'Cache-Control' => 'no-store',
        ]);
    }
}
