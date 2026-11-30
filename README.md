# Tenderski Kalkulator — Laravel 10 klon

PHP/MySQL verzija postojeće aplikacije sa nepromijenjenim frontend izgledom i funkcijama. Zahtijeva PHP 8.1, Laravel 10.50, Composer 2.x i MySQL 8. Node nije potreban jer je frontend statički i spreman u `public/`.

## Funkcije

- prijava, promjena lozinke, do 10 korisnika i administratorske kontrole
- odvojeni tenderi i materijali za svakog korisnika
- kategorije, podstavke, popusti, PDV i aukcijski scenariji
- automatsko čuvanje, historija zadnjih 200 izmjena i zaštita od praznog prepisivanja
- uvoz tekstualnih PDF i XLSX/CSV dokumenata, Excel XML izvoz i ispis
- admin statistika, aktivacija/deaktivacija i reset korisničkih podataka

## Lokalno pokretanje

1. Kopirati `.env.example` u `.env` i unijeti lokalnu MySQL bazu.
2. `composer install`
3. `php artisan key:generate`
4. `php artisan migrate --seed`
5. `php artisan serve`

Početna prijava je `admin` / `admin123`; odmah promijeniti lozinku.

## Mediasky staging

Projekt je zaključan na PHP 8.1 (`config.platform.php`) i ne traži Node, Redis ni bcmath. Na serveru:

```bash
cd /var/www/html/ensar-app
composer install --no-dev --optimize-autoloader
cp .env.example .env
# upisati DB_PASSWORD iz ~/.my.cnf, zatim:
php artisan key:generate
php artisan migrate --seed
setfacl -R -m u:www-data:rwX -m d:u:www-data:rwX storage bootstrap/cache
php artisan config:cache
php artisan route:cache
php artisan view:cache
```

`.env` koristi file cache/session, sync queue i log mailer. Server ograničava upload na 2 MB, pa PDF/XLSX dokument mora biti manji od toga. Skenirani PDF bez tekstualnog sloja zahtijeva OCR prije uvoza.

## Sigurnosna napomena

Laravel 10 je posljednja grana koja radi na serverovom PHP-u 8.1, ali Composer prijavljuje poznata sigurnosna upozorenja za ovu legacy granu. `composer.json` zato sadrži odobreni `audit.block-insecure=false`. Preporučena buduća migracija je PHP 8.2+ i podržana Laravel grana.
