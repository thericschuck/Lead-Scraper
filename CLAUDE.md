# CLAUDE.md — Lead Scraper

## Zweck
Erzeugt Excel-Listen mit Firmenkontakten für Cold-Call-Akquise (Schuck
Webdesign), gruppiert nach Branche × Stadt. Datenquelle: Google Places API
(New, Text Search) — kein Scraping.

## Stack
- Node.js, CommonJS (kein TypeScript hier, bewusst schlank gehalten)
- `exceljs` für den Excel-Export
- `node-fetch` für die API-Calls
- `dotenv` für den API Key

## Architektur
```
config.js             -> Branchen/Städte/Limits/Radius, einzige Stelle für Defaults
src/placesClient.js    -> reiner API-Call (Text Search + optionaler Umkreis/circle), kein Business-Logic
src/geocode.js         -> Ort -> Lat/Lng (Google Geocoding API), lokal gecacht in data/geocode-cache.json
src/dedupe.js          -> dedupliziert über place_id, merged Branchen bei Überlappung (pro Lauf)
src/seenStore.js       -> persistenter JSON-Store (data/seen-leads.json): merkt sich place_id +
                          normalisierte Telefon/Website über ALLE Läufe hinweg -> Cross-Run-Dedupe
src/matchAkquise.js     -> Normalisierung (Telefon/Website) + liest Akquise-Master-Excel
src/prompt.js          -> interaktiver CLI-Wizard (Branchen/Orte/Umkreis), readline/promises
src/queryLog.js        -> persistenter JSON-Store (data/query-log.json): merkt sich pro
                          Branche+Ort+Radius, wann zuletzt gesucht wurde -> Cooldown gegen
                          bezahlte Doppel-Anfragen (config.queryCooldownDays, --force übersteuert)
src/runScrape.js       -> die eigentliche Pipeline (Cooldown-Check -> Geocoding -> Suche ->
                          Dedupe -> Seen-Store-Filter -> Export), von index.js UND server.js genutzt
src/exportExcel.js      -> Excel-Struktur (3 Sheets: Ohne Website / Mit Website / Übersicht)
index.js               -> CLI-Einstieg: Wizard oder config.js -> runScrape(). Flags: --dry-run, --interactive
server.js              -> lokale Web-UI (nur Node's "http", kein Express/keine neue Library):
                          Formular -> POST /run streamt Live-Log -> /download liefert die xlsx
seedFromMaster.js       -> einmaliger Import: Akquise-Master-Datei -> Seen-Store (npm run seed-from-master)
```

**Cross-Run-Dedupe**: `index.js` exportiert bei jedem Lauf NUR Firmen, die noch nicht im
Seen-Store stehen (`data/seen-leads.json`, gitignored). Das ersetzt den manuellen Abgleich
gegen die Akquise-Master-Datei - einmalig mit `npm run seed-from-master` befüllen, danach
läuft der Abgleich automatisch bei jedem `npm start`.

**Umkreis-Suche**: `defaultRadiusKm` in config.js (bzw. im `--interactive`-Wizard abfragbar)
wird über `src/geocode.js` in einen Lat/Lng-Mittelpunkt übersetzt und als
`locationRestriction.circle` an die Text-Search-Anfrage mitgegeben. Braucht zusätzlich zur
"Places API (New)" die **"Geocoding API"** im selben GCP-Projekt aktiviert - falls der API Key
auf eine einzelne API eingeschränkt ist, muss "Geocoding API" mit freigeschaltet werden.

## Pflicht-Workflow für Änderungen (Step 1 vor jedem Code-Change)
Vor jeder Änderung: kurz analysieren, welche Datei(en) betroffen sind und ob
bestehende Patterns (dedupe-Logik, FieldMask-Ansatz, Sheet-Struktur)
eingehalten werden. Keine neue Library ohne vorher zu fragen — aktuell bewusst
nur 3 Dependencies.

## No-Gos
- Kein Scraping von Google Maps/LinkedIn/Xing-Seiten direkt (ToS-Verstoß) —
  ausschließlich die offizielle Places API nutzen
- Keine automatisierten E-Mail-Sends aus diesem Tool heraus bauen — die Liste
  ist für Cold Calls gedacht, E-Mail-Kaltakquise an Firmen ist rechtlich enger
- API Key niemals hart im Code, immer über `.env`
- Kein CAPTCHA-Bypass, kein Bot-Detection-Umgehen, falls mal auf HTML-basierte
  Quellen erweitert werden soll — dann lieber gar nicht

## Typische Erweiterungen, die anfallen könnten
- **Neue Branche/Stadt:** nur `config.js` ändern, kein Code-Touch nötig
- **Pagination für >20 Treffer pro Query:** Places API (New) Text Search
  unterstützt `pageToken` in der Response — bisher nicht implementiert, da
  20 Treffer pro Branche×Stadt meist ausreichen; bei Bedarf in
  `placesClient.js` ergänzen
- **CRM-Export statt Excel:** eigenes Modul in `src/`, `exportExcel.js` als
  Vorlage für Struktur nehmen, nicht anfassen
- **Filterung nach Google Rating (z.B. nur <4.0 Sterne = mehr Opportunity):**
  in `index.js` vor dem `exportToExcel`-Call einbauen

## Testing
Kein automatisiertes Test-Setup bisher — bei Änderungen an `placesClient.js`
oder `dedupe.js` manuell mit `npm run dry-run` und kleiner Branchen/Städte-Liste
verifizieren, bevor der echte (kostenpflichtige) Lauf gestartet wird.
`--dry-run` macht (auch in Kombination mit `--interactive`) weder echte Places-
noch Geocoding-Calls. Bei Änderungen an `seenStore.js`/`matchAkquise.js` reicht
es, `data/seen-leads.json` testweise zu löschen oder zu inspizieren (reines JSON,
keine Migration nötig).
