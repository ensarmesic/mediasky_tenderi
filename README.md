# mediasky_tenderi — MediaSky Tenderi (Laravel 10)

Aplikacija za pripremu ponuda na javnim nabavkama:

- **Analiza tendera (Claude AI):** ubacite tendersku dokumentaciju (PDF, Word, Excel), a Claude izdvaja sve što je potrebno da ponuda prođe: uslove kvalifikacije, dokumente za ponudu, garancije, rokove, kriterije, rizike, pitanja za ugovorni organ i kompletan predmjer. Svaki podatak ima izvor (dokument, stranica, tačka).
- **Checklista za ponudu:** uslovi i dokumenti se označavaju kako se prikupljaju, uz bilješke. Napredak vidi cijeli tim.
- **Pitaj Claude:** pitanja o konkretnom tenderu, s odgovorima iz dokumentacije.
- **Provjera ponude:** kada je ponuda sklopljena, skenirana ponuda (PDF) se ubaci na stranici analize, a Claude pregleda svaku stranicu: numeraciju (preskočeni, dupli i nedostajući brojevi), parafe, potpise, pečate i ovjere, kompletnost dokumenata prema TD, garanciju, starost uvjerenja i dosljednost podataka (cijena, naziv i ID ponuđača). Izvještaj navodi svaki problem sa stranicom i uputstvom šta ispraviti.
- **Kalkulator:** postojeći tenderski kalkulator sa svim funkcijama (kategorije, podstavke, materijali, PDV, scenariji umanjenja, Excel izvoz i uvoz u `.xlsx` formatu, ispis). Predmjer iz analize se prebacuje u kalkulator jednim klikom.
- **Obrasci za ponudu:** prilozi se izdvajaju iz PDF-a tenderske dokumentacije i popunjavaju na originalnim stranicama podacima firme, tendera i cijenama iz kalkulatora. Obrazac koji je izmjena TD zamijenila označen je kao "Van snage".
- **Lotovi:** svaki lot je zasebna ponuda, pa pri prebacivanju u kalkulator postaje zaseban tender; iznosi lotova se ne sabiraju.
- **Izmjene TD:** nova dokumentacija ažurira postojeću analizu samo razlikama. Poslije svake analize količine, rok i prilozi se bez AI-a porede s tekstom PDF-a.
- **Firma:** podaci firme za obrasce, arhiva dokumenata s rokovima važenja (uvjerenja iz čl. 45 važe tri mjeseca od izdavanja, čl. 72 st. 3) koja se automatski uparuje s uslovima iz tendera, i baza referenci.
- **Procjena učešća:** Claude upoređuje uslove tendera s podacima firme, referencama i arhivom i preporučuje da li učestvovati (uz konkretne korake).
- **Historija cijena:** kalkulator predlaže jedinične cijene iz ranijih kalkulacija za slične stavke.
- **Status tendera:** u pripremi, predato, dobijeno ili nije dobijeno, sa statistikom uspješnosti na Pregledu.
- **Podsjetnici e-mailom:** svako jutro zbirni e-mail s rokovima (ponude, pojašnjenje, obilazak lokacije, e-aukcija, žalba) i dokumentima koji ističu.
- **Dopisi:** Claude piše nacrt zahtjeva za pojašnjenje ili žalbe na TD, uz pozivanje na ZJN; nacrt se uređuje i preuzima kao Word.
- **Pregled:** predstojeći rokovi, uspješnost, dokumenti za obnovu, nedavne analize; administracija korisnika.

PHP 8.1+, Laravel 10, Composer 2. Node nije potreban: frontend je statički, u `public/` i `resources/static/`.

## Lokalno pokretanje

```bash
composer install
cp .env.example .env          # upisati bazu i ANTHROPIC_API_KEY
php artisan key:generate
php artisan migrate --seed
```

Aplikacija treba **dva procesa** (dva terminala):

```bash
php artisan serve                                  # web aplikacija, http://127.0.0.1:8000
php artisan queue:work --timeout=1800 --tries=1    # pozadinski radnik za Claude analize
```

Bez pozadinskog radnika analize ostaju „u redu čekanja”, a aplikacija to i javlja. Nakon izmjene PHP koda radnik treba ponovo pokrenuti (`php artisan queue:restart`).

Početna prijava je `CALC_APP_USER` / `CALC_APP_PASS` iz `.env`. Ako lozinka nije upisana, `migrate --seed` napravi slučajnu i ispiše je jednom.

## Claude (Anthropic API)

U `.env`:

```dotenv
ANTHROPIC_API_KEY=sk-ant-...          # https://platform.claude.com/settings/keys
ANTHROPIC_MODEL=claude-sonnet-5-5     # modeli po zadatku su u .env.example
ANTHROPIC_ANALYSIS_EFFORT=medium      # low | medium | high | xhigh | max
QUEUE_CONNECTION=database
```

Kako radi:

- Dokumenti se jednom šalju na Anthropic Files API i čuvaju se tamo najviše 90 dana (`ANTHROPIC_FILE_TTL`), kako bi pitanja mogla koristiti istu dokumentaciju bez ponovnog slanja. Brisanjem analize brišu se i sa Anthropic servera.
- PDF Claude čita direktno, uključujući tabele i skenirane stranice (do 600 stranica po analizi). Word i Excel se pretvaraju u tekst na serveru. Stari `.doc`/`.xls` formati nisu podržani; treba ih sačuvati kao `.docx`/`.xlsx` ili PDF.
- Rezultat je JSON koji aplikacija svodi na svoju šemu. Odgovor koji se ne može pročitati čuva se u `storage/app/ai-neuspjelo`, a trošak se ipak evidentira. Ako Claude odbije zahtjev, API ga automatski ponavlja na rezervnom modelu.
- Svaka analiza i pitanje se naplaćuju po potrošenim tokenima; potrošnja je vidljiva na tabu **Izvori** svake analize. Analiza se ne ponavlja automatski nakon greške.

**Zakon o javnim nabavkama:** Claude uz svaku analizu i pitanje dobija pregled ZJN BiH ("Sl. glasnik BiH" 39/14, 59/22 i 50/24) iz `resources/ai/zjn-bih.md`, provjeren prema službenom tekstu zakona i izmjena. Na osnovu tog pregleda uslovima i rizicima dodaje pravni osnov (npr. „čl. 45 st. (4) ZJN”) i provjerava da li je tenderska dokumentacija u skladu sa zakonom. Kad se zakon izmijeni, ažurira se samo taj fajl.

Kod: `app/Services/TenderAi/` (Claude klijent, šema rezultata i upute), `app/Jobs/` (pozadinski poslovi), `app/Http/Controllers/TenderAnalysisController.php` (API).

## Mediasky staging (server)

Adresa i pristup su u internom uputstvu. Server ima PHP 8.1 bez Node-a, Redis-a i bcmath-a, a korisnik nema sudo. Projekt je zato zaključan na PHP 8.1 (`config.platform.php`).

Nadogradnja (prvo backup baze: `mysqldump --no-tablespaces BAZA > ~/backup.sql`):

```bash
composer install --no-dev --optimize-autoloader
php artisan down
php artisan migrate --force
php artisan optimize
php artisan up
php artisan queue:restart
```

Na stagingu worker i raspored pokreće cron korisnika aplikacije (bez root-a):

```cron
* * * * * flock -n /tmp/tenderi-worker.lock php /putanja/do/aplikacije/artisan queue:work --timeout=1800 --tries=1 --sleep=3 >> /putanja/do/aplikacije/storage/logs/worker.log 2>&1
* * * * * php /putanja/do/aplikacije/artisan schedule:run >> /dev/null 2>&1
```

**Obavezno na serveru:**

1. **Pozadinski radnik** mora stalno raditi, npr. kao systemd servis ili Supervisor program:

   ```ini
   [program:tenderi-queue]
   command=php /var/www/html/mediasky_tenderi/artisan queue:work --timeout=1800 --tries=1 --sleep=3
   user=www-data
   autostart=true
   autorestart=true
   stopwaitsecs=1810
   ```

   Nakon svakog deploya: `php artisan queue:restart`. Vrijednost `retry_after` za database red (`DB_QUEUE_RETRY_AFTER`, zadano 1900 s) mora ostati veća od `--timeout`, inače drugi radnik preuzme analizu koja još traje i označi je kao neuspjelu.

   PHP mora imati CA certifikate za HTTPS prema api.anthropic.com (`curl.cainfo` i `openssl.cafile` u `php.ini`). Na Linux serverima je to obično već podešeno; bez toga analiza pada s greškom veze.

2. **`QUEUE_CONNECTION=database`**, ne `sync`. Sa `sync` analiza (nekoliko minuta) bi se izvršavala unutar HTTP zahtjeva i prekinuo bi je PHP/web server timeout.

3. **Limit za upload.** Aplikacija prima do 50 MB po dokumentu tenderske dokumentacije, a skenirane ponude za provjeru do 100 MB po PDF-u i 200 MB ukupno. U `php.ini` postaviti npr. `upload_max_filesize = 100M` i `post_max_size = 210M`, a u web serveru `client_max_body_size 210m;` (nginx) ili `LimitRequestBody` (Apache).

4. Server mora imati izlazni HTTPS pristup prema `api.anthropic.com`.

5. **Podsjetnici e-mailom:** u `.env` postaviti SMTP (`MAIL_MAILER=smtp`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_ENCRYPTION`, `MAIL_FROM_ADDRESS`) i `APP_URL` na stvarnu adresu aplikacije (linkovi u e-mailu), te dodati Laravel scheduler u cron:

   ```cron
   * * * * * cd /var/www/html/mediasky_tenderi && php artisan schedule:run >> /dev/null 2>&1
   ```

   Podsjetnici se šalju svako jutro u 7:00 (`php artisan tenders:reminders`; probno bez slanja: `--dry-run`). Svaki korisnik upisuje svoj e-mail na stranici Nalog. Lokalno je `MAIL_MAILER=log`, pa se e-mailovi upisuju u `storage/logs/laravel.log`.

6. **Produkcija, sigurnost i brzina** (svaki deploy):

   - u `.env`: `APP_ENV=production`, `APP_DEBUG=false` (inače greške otkrivaju detalje servera), jak `APP_KEY` (`php artisan key:generate` samo pri prvom postavljanju);
   - aplikaciju posluživati preko HTTPS i postaviti `SESSION_SECURE_COOKIE=true`;
   - `ANTHROPIC_MONTHLY_BUDGET_USD` (mjesečni AI budžet aplikacije) i limit potrošnje u Claude Console;
   - nakon deploya: `composer install --no-dev --optimize-autoloader`, `php artisan migrate --force`, `php artisan optimize` (keš konfiguracije, ruta i prikaza) i `php artisan queue:restart`;
   - `.env` i `storage/` ne smiju biti dostupni preko weba (document root je `public/`).

   Dokumenti tendera i skenirane ponude šalju se u Anthropic Files API radi analize i brišu se s Anthropic servera kada se analiza ili provjera obriše. Ako dokumenti sadrže lične podatke (npr. kopije ličnih karata), uskladite to sa internim pravilima o zaštiti ličnih podataka.

## Testovi

```bash
php artisan test
```

Testovi ne zovu Claude: koriste lažni AI klijent i simulirane HTTP odgovore Anthropic API-ja.

## Sigurnosna napomena

Aplikacija ima: prijavu sa ograničenjem pokušaja, provjeru prava na svakoj API ruti (korisnik vidi samo svoje analize, administrator sve), sesijski kolačić `HttpOnly` i `SameSite=Lax`, odbijanje izmjena poslanih s drugih sajtova (`Origin` / `Sec-Fetch-Site`), sigurnosna HTTP zaglavlja, provjeru tipa i veličine svakog uploada, ograničenje broja AI zahtjeva po minuti i mjesečni AI budžet, te escapovanje svakog teksta prije prikaza. API ključ se nikad ne šalje u preglednik.

Laravel 10 je posljednja grana koja radi na serverovom PHP-u 8.1 i više ne dobija sigurnosne zakrpe. `composer audit` prijavljuje upozorenja za Laravel 10 i Carbon 2 koja se uglavnom odnose na funkcije koje aplikacija ne koristi (Vite, broadcasting, potpisani URL-ovi, PostgreSQL, Blade komponente, povjerljivi proxy); relevantna su ublažena u kodu (stroža validacija e-maila i iznosa, ograničenje veličine JSON zahtjeva). `phpoffice/math` (XXE pri čitanju MathML-a) se ne može iskoristiti jer aplikacija Word dokumente samo piše. `composer.json` zato sadrži odobreni `audit.block-insecure=false`. **Preporuka:** nadogradnja servera na PHP 8.3 i Laravel 12, nakon čega `composer audit` treba biti čist.
