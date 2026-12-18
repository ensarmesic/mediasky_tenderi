<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    use CreatesApplication;

    /** Upisuje tender u zajednički kalkulator; $tender ima oblik koji šalje preglednik. */
    protected function calculatorTender(\App\Models\User $user, array $tender): \App\Models\CalculatorTender
    {
        $content = json_decode(json_encode($tender));

        return \App\Models\CalculatorTender::create(\App\Models\CalculatorTender::columns($content) + [
            'uid' => $tender['id'] ?? 't-'.bin2hex(random_bytes(6)), 'created_by' => $user->id, 'updated_by' => $user->id,
        ]);
    }
}
