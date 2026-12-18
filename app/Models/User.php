<?php

namespace App\Models;

// use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    use HasApiTokens, HasFactory, Notifiable;

    /**
     * The attributes that are mass assignable.
     *
     * @var array<int, string>
     */
    protected $fillable = [
        'name', 'username', 'is_admin', 'is_active', 'notify_email', 'reminders_enabled',
        'email',
        'password',
    ];

    /**
     * The attributes that should be hidden for serialization.
     *
     * @var array<int, string>
     */
    protected $hidden = [
        'password',
        'remember_token',
    ];

    /**
     * The attributes that should be cast.
     *
     * @var array<string, string>
     */
    protected $casts = [
        'email_verified_at' => 'datetime',
        'password' => 'hashed', 'is_admin' => 'boolean', 'is_active' => 'boolean', 'reminders_enabled' => 'boolean',
        'last_login_at' => 'datetime', 'previous_login_at' => 'datetime',
    ];

    /** Ime za prikaz kolegama; stariji nalozi imaju samo korisničko ime. */
    public function displayName(): string
    {
        return trim((string) $this->name) ?: $this->username;
    }
}
