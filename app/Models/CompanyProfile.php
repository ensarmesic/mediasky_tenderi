<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Podaci firme za popunjavanje obrazaca u ponudama (jedan zapis za cijelu firmu). */
class CompanyProfile extends Model
{
    public const FIELDS = [
        'name' => 'Puni naziv firme',
        'short_name' => 'Skraćeni naziv',
        'address' => 'Adresa (ulica i broj)',
        'city' => 'Grad / općina',
        'postal_code' => 'Poštanski broj',
        'id_number' => 'ID broj (IDB/JIB)',
        'vat_number' => 'PDV broj',
        'in_vat_system' => 'U sistemu PDV-a',
        'registration' => 'Registracija (sud, broj rješenja / MBS)',
        'activity' => 'Pretežna djelatnost (šifra i naziv)',
        'phone' => 'Telefon',
        'fax' => 'Faks',
        'email' => 'E-mail',
        'website' => 'Web stranica',
        'bank_name' => 'Banka',
        'bank_account' => 'Broj transakcijskog računa',
        'director_name' => 'Ime i prezime ovlaštenog lica',
        'director_title' => 'Funkcija ovlaštenog lica',
        'director_id_card' => 'Broj lične karte ovlaštenog lica',
        'director_id_issued_by' => 'Lična karta izdata od (organ)',
        'contact_name' => 'Kontakt osoba za ponude',
        'contact_phone' => 'Telefon kontakt osobe',
        'contact_email' => 'E-mail kontakt osobe',
        'employees_count' => 'Broj zaposlenih',
        'default_payment_days' => 'Uobičajeni rok plaćanja (dana)',
    ];

    protected $fillable = ['data', 'updated_by'];

    protected $casts = ['data' => 'array'];

    public static function current(): self
    {
        return self::query()->first() ?? new self(['data' => []]);
    }

    /** Svi podaci, s praznim stringom za polja koja nisu popunjena. */
    public function values(): array
    {
        $data = $this->data ?? [];
        $out = [];
        foreach (array_keys(self::FIELDS) as $key) {
            $out[$key] = $key === 'in_vat_system' ? (bool) ($data[$key] ?? true) : trim((string) ($data[$key] ?? ''));
        }
        if ($out['director_title'] === '') {
            $out['director_title'] = 'Direktor';
        }

        return $out;
    }

    /** Podaci bez kojih obrazac nije neispravan, ali polja u prilozima ostaju prazna (nazivi za prikaz). */
    public function missingRecommended(): array
    {
        $values = $this->values();
        $used = ['postal_code', 'vat_number', 'phone', 'email', 'bank_name', 'bank_account', 'director_id_card', 'director_id_issued_by', 'contact_name', 'employees_count', 'default_payment_days'];

        return array_values(array_map(fn ($key) => self::FIELDS[$key], array_filter($used, fn ($key) => $values[$key] === '')));
    }

    public function missingForForms(): array
    {
        $values = $this->values();
        $required = ['name', 'address', 'city', 'id_number', 'director_name'];

        return array_values(array_filter($required, fn ($key) => $values[$key] === ''));
    }
}
