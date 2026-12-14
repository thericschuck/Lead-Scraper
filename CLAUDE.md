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
src/placesClient.js    -> reiner API-Call (Text Search + optionaler Umkreis/circle), kein Business-Logic.
                          FieldMask holt neben den Kernfeldern auch googleMapsUri/
                          primaryTypeDisplayName/openingDate - alle in derselben "Enterprise"-
                          Preisstufe wie die ohnehin schon nötigen Telefon/Website/Status-Felder,
                          kosten also nichts extra (Preisstufe wird vom teuersten angefragten Feld
                          bestimmt, siehe Kommentar in runScrape.js). includeFutureOpeningBusinesses:
                          true holt zusätzlich Firmen mit businessStatus FUTURE_OPENING (bald
                          eröffnend, noch nicht in Betrieb) - für Kaltakquise ein sehr heißer
                          Lead-Typ, sonst per API-Default ausgeblendet. Bewusst NICHT drin:
                          editorialSummary/generativeSummary/reviewSummary (KI-Zusammenfassungen) -
                          lösen die noch teurere "Enterprise + Atmosphere"-Stufe aus (+~14%).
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
                          Formular -> POST /run streamt Live-Log -> /download liefert die xlsx.
                          Branchen/Orte-Felder sind Dropdowns mit Checkbox-Liste (createMultiSelect, vanilla JS,
                          kein Library): Suche, "Alle gefundenen wählen", "Auswahl leeren", bei Branchen
                          zusätzlich "Kategorie wählen". Gefüttert aus public/data/*.json; Auswahl landet als
                          kommagetrennter String in einem Hidden-Input - Formular-Submit unverändert.
                          Doppelte Gemeindenamen bekommen das Bundesland angehängt ("Aach Baden-Württemberg").
                          Ergebnis-Tabelle: Checkbox-Spalte; Schnell-Check und KI-Analyse gelten für die
                          Auswahl, ohne Auswahl für ALLE gefilterten Leads (nicht nur die Seite), laufen in
                          Blöcken und sind abbrechbar (Server stoppt via res "close").
                          Web-UI zeigt außerdem den zuletzt exportierten Stand direkt als Tabelle
                          (GET /leads.json liest die neueste Datei im output-Ordner zurück, siehe
                          getLatestOutputFile) inkl. Sortierung nach
                          Bewertungsanzahl und optionalem Website-Gesundheitscheck (POST
                          /check-websites, streamt NDJSON, nutzt src/websiteCheck.js).
                          Umskinnbar per Theme (THEMES-Objekt + renderForm(theme)): GET / -> Schuck-
                          Branding, GET /mysales -> Demo-Ansicht im Markenstil von MySales Consulting
                          (Farben/Fonts/Logo 1:1 von mysales-consulting.de übernommen, eigene
                          Branchen-/Orte-Vorauswahl für deren Zielgruppe). Backend/Scrape-Logik ist für
                          alle Themes identisch - ein neues Theme heißt: neuer THEMES-Eintrag + Route,
                          kein Duplikat der Seite. Sternenhintergrund-Palette wird pro Theme aus der
                          Akzentfarbe abgeleitet (deriveStarPalette), nicht hart codiert.
src/websiteCheck.js    -> leichter HTTP-Check einer einzelnen Lead-Website (erreichbar? Statuscode?
                          Ladezeit? Mobile-Viewport-Tag? Park-/Baustellenseiten-Muster?) - nur die
                          eigene Website des Leads, kein Scraping fremder Plattformen. Nur auf Abruf
                          in der Web-UI, läuft nicht automatisch bei jedem Scrape-Lauf mit.
public/data/branchen-typen.json -> vollständige Google Places API "Table A"-Typenliste, ins Deutsche
                          übersetzt, gruppiert nach Kategorie - Datenquelle für die Branchen-Combobox.
                          Geographical Areas/Natural Features (Table A) und ganz Table B bewusst
                          ausgeschlossen (Adress-/Geocoding-Komponenten, keine Geschäftskategorien).
                          Regenerieren nur bei Bedarf (Google ändert die Typenliste selten) - Quelle:
                          developers.google.com/maps/documentation/places/web-service/place-types
public/data/gemeinden.json -> alle ~10.900 deutschen Gemeinden (Name, Bundesland, PLZ) aus dem
                          amtlichen Destatis-Gemeindeverzeichnis (GV100AD) - Datenquelle für die
                          Orte-Combobox. Wird quartalsweise von Destatis aktualisiert; bei Bedarf neu
                          generieren (aktuelle Quartalsausgabe unter destatis.de/.../GVAuszugQ/
                          herunterladen, mit exceljs parsen: Satzart "60" = Gemeinde-Zeile mit
                          vollständigen Daten, "10" = Bundesland-Kopfzeile für die Zuordnung).
src/websiteAudit.js    -> KI-Website-Analyse: Playwright öffnet die EIGENE Website eines Leads (Desktop+Mobil-
                          Screenshot, Technik-Fakten, Impressum), Claude (config.auditModel, strukturierte Ausgabe
                          per output_config.format - erzwungenes tool_choice lehnt Sonnet 5.5 ab) liefert Relaunch-Bedarf 1-10, Schwächen, Gesprächsaufhänger,
                          Angebots-Ansätze, Ansprechpartner. Tote Websites -> Bedarf 10 ohne KI-Kosten.
                          Cache pro Domain in data/website-audits.json (src/auditStore.js, 90 Tage).
                          Braucht ANTHROPIC_API_KEY in .env + einmalig `npx playwright install chromium`.
                          Auslöser: Web-UI-Button "KI-Analyse für diese Seite", Toggle im Formular oder
                          CLI `npm run audit` (max. config.maxAuditsPerRun pro Lauf).
src/leadClassify.js    -> Website-Typ: keine | social | verzeichnis | eigene. Facebook/Instagram/Branchenbuch
                          zählt als "Nur Social/Verzeichnis" (= Lead ohne eigene Website). seenStore nutzt
                          Website-Schlüssel nur für "eigene" (sonst blendet die erste facebook.com-Firma alle
                          weiteren aus). leadKey() = stabiler Schlüssel (Telefon/Domain) für Anruf-Status.
src/leadScore.js       -> Prio-Score 0-100 (keine/Social-Website, KI-Relaunch-Bedarf, bald eröffnend,
                          Bewertungen, ohne Telefon = Abzug). Gewichte stehen offen im File.
src/leadEnrich.js      -> reichert Excel-Zeilen an (Typ, Score, Audit-Cache, Anruf-Status); genutzt von
                          /leads.json UND Excel-Export, damit beide denselben Stand zeigen.
src/callStore.js       -> Anruf-Status + Notiz pro Lead (data/call-status.json), Web-UI-Spalte "Anruf".
                          GET /download-full baut die Excel mit aktuellem Stand (KI + Anruf-Status) neu.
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
- **Pagination:** implementiert (`placesClient.js`, `config.maxPagesPerQuery`, max. 3 Seiten = 60
  Treffer). Jede Seite ist ein bezahlter Request - die Kostenschätzung in `runScrape.js`
  zeigt die Obergrenze, das Log danach die tatsächlichen Requests. `maxPagesPerQuery: 1` = altes Verhalten.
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
