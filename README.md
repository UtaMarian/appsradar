# Radar apartamente

Caută zilnic apartamente **noi** pe Storia, OLX, Imoradar24 (care include și anunțurile de pe Imobiliare.ro), Homezz și Anuntul.ro, le filtrează după preferințele din `config.json`, elimină duplicatele și îți arată **top 20** după scor.

## Cum îl folosești

| Ce vrei | Comandă (în folderul proiectului) |
|---|---|
| Rulare acum + deschide raportul | dublu-click pe `ruleaza.cmd` |
| Test fără să marchez anunțurile ca văzute | `node src/radar.mjs --dry-run` |
| **Interfața în IIS, pornită continuu** (recomandat; PowerShell ca Administrator) | `powershell -ExecutionPolicy Bypass -File instaleaza-iis.ps1` |
| Scoate din IIS | `... instaleaza-iis.ps1 -Dezinstaleaza` |
| Alternativ, fără IIS: pornire la logare din Task Scheduler | `powershell -ExecutionPolicy Bypass -File programeaza.ps1` |
| Oprire programare | `... programeaza.ps1 -Sterge` |
| Interfața web (istoric, urmărite, vizionări) | dublu-click pe `interfata.cmd` sau `npm run web` → http://localhost:5178 |

## Alerte și urmărirea prețului

- **IIS** (`instaleaza-iis.ps1`): site-ul „Radar apartamente” pe http://localhost:5178, doar de pe acest calculator. IIS pornește node prin „ASP.NET Core Module V2” odată cu Windows (și înainte de logare), îl ține pornit și îl repornește dacă se oprește. La fiecare pornire a serverului se face o rulare (email doar dacă e ceva nou). Jurnalele node sunt în `rezultate/iis/`. Scriptul șterge programarea din Task Scheduler, ca să nu se dubleze rularea. După `git pull` cu modificări la server: reciclează application pool-ul `RadarApartamente` din IIS Manager.
- Alternativ, programarea (`programeaza.ps1`) pornește interfața web la logare, ascunsă, și face o rulare la 2 minute după logare. Acea rulare trimite email **doar** dacă găsește anunțuri noi sau schimbări la anunțurile urmărite (subiectul începe cu 🔔). În rest, radarul rulează doar când apeși „Rulează acum” în interfață.
- `interfata.cmd` doar deschide browserul dacă interfața rulează deja.
- **Anunțurile urmărite** sunt verificate cel mult o dată la `watch.checkEveryHours` (4 h). Dacă prețul se schimbă cu cel puțin `watch.minPriceChange` (500 €) sau anunțul dispare (vândut/retras), primești email. Istoricul de preț e pe pagina anunțului în interfață, cu butonul „Verifică acum”. Anunțurile „respins” sau „cumpărat” nu mai sunt verificate.
- Două rulări nu pornesc niciodată în paralel (`data/radar.lock`).

## Interfața web

- **Istoric rulări:** fiecare rulare e salvată în `data/runs/`; le vezi grupate pe zile. Pe fiecare anunț ai **☆ Urmărește** și **Ignoră** (Ignoră scrie în `data/ignorate.txt`).
- **Urmărite:** anunțurile urmărite, grupate pe status (nou → de contactat → vizionare programată → vizionat → ofertă → cumpărat/respins). Fiecare are dată și oră de vizionare, contact, notițe, plusuri/minusuri, notă 1-5, checklist de vizionare și cost total estimat. Totul se salvează automat în `data/watchlist.json`.
- **Vizionări:** vizionările programate în ordine, cu export `.ics` (Google Calendar, Outlook, telefon) și link „+ Google Calendar” pe fiecare.
- Poți porni o rulare și din interfață („Rulare test” nu marchează nimic și nu trimite email).

Rezultatele se salvează în `rezultate/AAAA-LL-ZZ.html`; ultimul raport e mereu în `rezultate/ultimul.html`.

## Reguli

- **Doar anunțuri noi:** din ultimele `maxAgeHours` (72 h) și pe care nu ți le-a mai arătat. Același apartament postat de altă agenție a doua zi e recunoscut și nu mai apare.
- **Zone:** dacă anunțul are coordonate exacte (Storia, unele OLX), verificarea se face pe hartă: cercurile din `zones` sau maximum `metroMaxMeters` (500 m) de stațiile din `metroOnlyStations`. Fără coordonate, zona se ia din text și apare cu ⚠.
- **Stații „doar lângă metrou”:** fără hartă, anunțul trebuie să pomenească „metrou + stația”. Se exclude dacă scrie mai mult de 6-7 minute până la metrou sau dacă pomenește zone cunoscute ca fiind departe (`metroTextOnlyExclude`, de ex. Pallady).
- **Etaj:** exclude parter, demisol, mansardă și ultimul etaj. Dacă nu se știe totalul de etaje, anunțul rămâne, cu avertisment.
- **An:** bloc construit în `minYear` (2010) sau mai târziu, sau aflat în construcție.

**Scor (0-100):** preț/m² față de mediana zilei (35 p), zonă confirmată pe hartă (15 p), bloc nou (15 p), distanța până la metrou (10 p), anunț proaspăt (10 p), suprafață (5 p), proprietar direct (5 p), etaj complet specificat (5 p).

## Ajustări uzuale (în `config.json`)

- **Prea puține rezultate?** Mărește `metroMaxMeters` la 700-800, coboară `minYear` la 2005 sau mărește `maxAgeHours`.
- **Ascunde un anunț:** pune id-ul lui (de ex. `storia:10822347`, apare jos pe fiecare card) pe un rând în `data/ignorate.txt`.
- **De ce n-a apărut anunțul X?** Caută-l în `data/ultima-rulare.tsv`, care conține motivul pentru fiecare anunț colectat.
- **Zonă nouă:** adaugă un obiect în `zones` cu `keywords` (text fără diacritice) și `circles` (`[lat, lon, rază_m]`; coordonatele le iei din Google Maps, click-dreapta pe hartă).

## Email

Rularea zilnică îți trimite un singur email cu toate anunțurile noi (poză, preț, zonă, etaj, an, link).

**Configurare pentru Gmail (5 minute):**
1. Contul Google trebuie să aibă **verificarea în doi pași** activată: https://myaccount.google.com/security
2. Creează o **parolă de aplicație**: https://myaccount.google.com/apppasswords. Dă-i un nume (de ex. „Radar apartamente”) și copiază codul de 16 litere. Parola normală a contului **nu** funcționează aici.
3. Copiază `email.example.json` ca `email.json` și completează:
   - `user`: adresa ta de Gmail
   - `password`: parola de aplicație de 16 litere (spațiile nu contează)
   - `to`: unde vrei să primești emailul (poate fi aceeași adresă)
4. Testează cu `node src/radar.mjs --test-email`.

**Alte setări:**
- **Yahoo sau Outlook:** pune `"provider": "yahoo"` sau `"outlook"`, tot cu parolă de aplicație.
- **Alt furnizor:** completează `"host"`, `"port"` și `"secure"`.
- **Fără email în zilele fără anunțuri noi:** pune `"sendWhenEmpty": false`.
- **Dacă trimiterea eșuează:** anunțurile nu sunt marcate ca văzute, se trimit la următoarea rulare, iar raportul se deschide în browser.

**Previzualizare email:** `rezultate/ultimul-email.html`. Ca să vezi și anunțurile deja trimise, rulează `node src/radar.mjs --dry-run --ignore-history`.

Fișierul `email.json` conține parola de aplicație: nu-l trimite nimănui. O poți revoca oricând din pagina de la pasul 2.

## Note

- Cererile sunt rare (o pagină la ~1,2 secunde) și doar pentru uz personal. Dacă un site își schimbă structura, sursa respectivă dă eroare, iar eroarea apare în statisticile raportului; celelalte surse merg în continuare.
- Imobiliare.ro blochează accesul automat direct, așa că anunțurile de acolo vin prin Imoradar24. Publi24 blochează și el accesul automat, la fel Romimo (aceeași platformă). Codul pentru Romimo există (`src/sources/romimo.mjs`), dar e oprit în `config.json` (`"romimo": false`); îl poți încerca din nou punând `true`.
- Anuntul.ro nu are filtre în adresă: radarul citește cele mai noi pagini și filtrează local. Agențiile reactualizează anunțurile zilnic, deci data de acolo e a reactualizării; anunțurile deja văzute sunt recunoscute după istoric.
- Prima rulare durează ~6 minute (citește detaliile fiecărui anunț Storia). Următoarele durează 1-2 minute, pentru că detaliile sunt păstrate în cache.
