<!doctype html>
<html lang="bs">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:24px;background:#f4f6f9;font-family:Segoe UI,Arial,sans-serif;color:#0f1b2a">
  <div style="max-width:620px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
    <div style="padding:20px 24px;background:#1570c0;color:#ffffff">
      <div style="font-size:12px;letter-spacing:.06em;text-transform:uppercase;opacity:.85">MediaSky Tenderi</div>
      <div style="font-size:20px;font-weight:700;margin-top:4px">Podsjetnik za {{ now()->format('d.m.Y.') }}</div>
    </div>
    <div style="padding:20px 24px">
      <p style="margin:0 0 16px">Pozdrav {{ $username }}, ovo su rokovi koji zahtijevaju pažnju:</p>
      <table role="presentation" style="width:100%;border-collapse:collapse">
        @foreach ($events as $event)
          @php
            $color = $event['days'] <= 1 ? '#c2362b' : ($event['days'] <= 3 ? '#a86a0c' : '#1570c0');
            $when = $event['days'] === 0 ? 'DANAS' : ($event['days'] === 1 ? 'SUTRA' : 'za '.$event['days'].' dana');
          @endphp
          <tr>
            <td style="padding:12px 0;border-top:1px solid #e2e8f0;vertical-align:top;width:96px">
              <div style="font-weight:700;color:{{ $color }}">{{ $when }}</div>
              <div style="font-size:12px;color:#66778a">{{ \Illuminate\Support\Carbon::parse($event['date'])->format('d.m.Y.') }}{{ $event['time'] ? ' u '.$event['time'] : '' }}</div>
            </td>
            <td style="padding:12px 0 12px 12px;border-top:1px solid #e2e8f0;vertical-align:top">
              <div style="font-weight:700">{{ $event['label'] }}</div>
              <div style="font-size:14px;color:#334355;margin-top:2px">{{ $event['title'] }}</div>
              <a href="{{ rtrim($appUrl, '/') . $event['url'] }}" style="display:inline-block;margin-top:6px;font-size:13px;color:#1570c0">Otvori u aplikaciji</a>
            </td>
          </tr>
        @endforeach
      </table>
    </div>
    <div style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;color:#66778a">
      Podsjetnike možete isključiti na stranici Nalog. Rok za pojašnjenje računa se kao deset dana prije roka za ponude (čl. 56 ZJN) ako tenderska dokumentacija ne navodi drugačije.
    </div>
  </div>
</body>
</html>
