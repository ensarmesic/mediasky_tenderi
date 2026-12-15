<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

/** Zbirni dnevni podsjetnik: rokovi tendera i dokumenti koji ističu. */
class TenderRemindersMail extends Mailable
{
    use Queueable;

    /** @param list<array> $events */
    public function __construct(public string $username, public array $events, public string $appUrl)
    {
    }

    public function envelope(): Envelope
    {
        $urgent = count(array_filter($this->events, fn ($e) => $e['days'] <= 1));
        $count = count($this->events);
        $subject = $urgent
            ? "Podsjetnik: {$urgent} hitn".($urgent === 1 ? 'i rok' : 'a roka').' (MediaSky Tenderi)'
            : "Podsjetnik: {$count} ".($count === 1 ? 'rok' : 'rokova').' (MediaSky Tenderi)';

        return new Envelope(subject: $subject);
    }

    public function content(): Content
    {
        return new Content(view: 'mail.tender-reminders');
    }
}
