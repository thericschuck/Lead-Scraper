# Lead Scraper — Cold-Call-Listen für Schuck Webdesign

Erzeugt eine Excel-Liste mit Firmen (Name, Adresse, Telefon, Website, Rating)
für Kaltakquise, basierend auf Branchen × Städten. Nutzt die **Google Places
API (Text Search, New)** — offiziell, lizenziert, kein HTML-Scraping.

## Setup

```bash
npm install
cp .env.example .env
```

Trag deinen Google Places API Key in `.env` ein:

```
GOOGLE_PLACES_API_KEY=dein-echter-key
```

### API Key besorgen (falls noch nicht vorhanden)

1. https://console.cloud.google.com → Projekt erstellen (oder bestehendes nutzen)
2. **APIs & Dienste → Bibliothek** → "Places API (New)" suchen → Aktivieren
3. **Zusätzlich**: "Geocoding API" suchen → Aktivieren (wird für den Umkreis-Parameter gebraucht)
4. Abrechnung verknüpfen (Kreditkarte nötig, aber es gibt monatliches Freikontingent)
5. **APIs & Dienste → Anmeldedaten** → API-Schlüssel erstellen
6. Den Key auf "Places API (New)" **und** "Geocoding API" einschränken (Sicherheit) —
   nur eine der beiden einzuschränken führt zu 403-Fehlern bei der jeweils anderen

## Einmalig: bestehende Akquise-Liste importieren

Falls es schon eine Akquise-Excel mit bereits kontaktierten Firmen gibt, einmalig
importieren, damit die nie wieder als "neuer Lead" auftauchen:

```bash
npm run seed-from-master
```

Liest standardmäßig die in `config.js` (`masterAkquiseFile`) hinterlegte Datei. Kann
gefahrlos mehrfach laufen (nur additiv) — z.B. erneut ausführen, wenn die Master-Datei
aktualisiert wurde.

## Vor dem echten Lauf: Dry-Run

Zeigt dir alle Queries und die geschätzten Kosten, **ohne** echte API-Calls zu machen
(auch kein Geocoding):

```bash
npm run dry-run
```

## Echten Lauf starten

```bash
npm start
```

Nutzt die Vorgaben aus `config.js`. Ergebnis liegt danach als eigene, zeitgestempelte
Datei in `output/` (z.B. `leads_2026-09-16_14-32-05.xlsx` — jeder Lauf schreibt eine
neue Datei statt die vorherige zu überschreiben) mit drei Tabs — enthält **nur neue**
Leads, die weder in einem früheren Lauf noch (nach `seed-from-master`) in der
Akquise-Master-Datei vorkamen:
- **Ohne Website (Prio)** — die heißesten Leads für dich
- **Mit Website** — falls du die trotzdem sehen willst
- **Übersicht** — Zahlen zum Lauf

## Interaktiver Modus (Terminal)

Statt `config.js` zu editieren, kann man Branchen/Orte/Umkreis direkt im Terminal eingeben:

```bash
npm run interactive
```

Enter ohne Eingabe übernimmt jeweils den Standardwert aus `config.js`. Funktioniert auch
kombiniert mit `--dry-run`: `node index.js --interactive --dry-run`.

## Web-Oberfläche

Formular mit Branchen/Orte/Umkreis, Start-Knopf, Live-Log und Download-Link - lokal, im
Browser:

```bash
npm run web
```

Dann [http://localhost:3000](http://localhost:3000) öffnen. Die Felder sind mit den
Werten aus `config.js` vorausgefüllt und lassen sich vor dem Start überschreiben. Ein
Häkchen bei "Dry-Run" zeigt nur die Query-Vorschau + Kostenschätzung, ohne echte
API-Calls. Nach einem echten Lauf steht das Ergebnis über den Download-Link bereit
(immer die zuletzt geschriebene Datei aus `output/`).

## Cross-Run-Dedupe (Seen-Store)

Jeder Lauf merkt sich in `data/seen-leads.json` (lokal, JSON, keine Datenbank), welche
Firmen (über `place_id` sowie normalisierte Telefonnummer/Website) schon mal gefunden
wurden. Ein erneuter Lauf mit denselben oder überlappenden Branchen/Orten liefert dadurch
nur noch wirklich Neues — man muss nicht mehr manuell gegen alte Excel-Exports oder die
Akquise-Datei abgleichen. Formatierungsunterschiede (Leerzeichen, führende `0` vs.
Landesvorwahl, `www.`, `https://`) werden dabei ignoriert.

`data/` ist gitignored — die Datei ist reiner lokaler Lauf-Zustand, kein Code.

## Umkreis-Suche

`defaultRadiusKm` in `config.js` (Standard: 15 km) schränkt die Suche über einen echten
Radius um den geokodierten Ortsmittelpunkt ein, statt sich nur auf den Textstring
"`<Branche> in <Ort>`" zu verlassen. Geocoding-Ergebnisse werden in
`data/geocode-cache.json` gecacht — derselbe Ort wird nicht bei jedem Lauf erneut (und
bezahlt) abgefragt.

## Cooldown (keine unnötigen Doppel-Anfragen)

Dieselbe Branche+Ort-Kombination wird innerhalb von `queryCooldownDays` (Standard: 30
Tage, `config.js`) nicht erneut bei Google gesucht — Firmendaten ändern sich nicht
schnell genug, um bei jedem Testlauf erneut dafür zu bezahlen. Steht in
`data/query-log.json`. Dry-Run zeigt an, was übersprungen würde, bevor echtes Geld
ausgegeben wird. Zum bewussten Erzwingen einer erneuten Suche (z.B. nach längerer
Zeit, oder für eine gezielte Nachprüfung): `node index.js --force` bzw. die
"Cooldown ignorieren"-Checkbox im Web-UI.

## Anpassen

Alles Wichtige steht in `config.js`:
- `branchen`: Liste der Suchbegriffe
- `staedte`: Zielorte
- `defaultRadiusKm`: Umkreis pro Ort in km
- `queryCooldownDays`: nach wie vielen Tagen dieselbe Kombination erneut gesucht werden darf
- `maxResultsPerQuery`: wie viele Treffer pro Kombination (max. 20 pro Request)
- `masterAkquiseFile`: Pfad zur Akquise-Master-Datei für `npm run seed-from-master`

Kein Code-Change nötig, um Branchen oder Städte zu ändern — oder `npm run interactive`
für einen einmaligen Lauf mit abweichenden Werten nutzen.

## Kosten

Google Places API (New) Text Search kostet grob $35 pro 1000 Requests (Text Search
**"Enterprise"**-SKU-Stufe — unser FieldMask braucht Telefon/Website/Status, die diese
Stufe auslösen; Rating/Bewertungsanzahl liegen in derselben Stufe und kosten dadurch
nichts extra), die Geocoding API grob $5 pro 1000 Requests (**Preise unbedingt selbst
auf** https://developers.google.com/maps/billing-and-pricing/pricing **verifizieren**,
ändern sich und sind gestaffelt nach Volumen — bei sehr hohem Volumen günstiger).
Geocoding-Kosten fallen dank Cache (`data/geocode-cache.json`) nur beim jeweils ersten
Lauf pro Ort an, und dieselbe Branche+Ort-Kombination wird dank Cooldown
(`queryCooldownDays`, Standard 30 Tage) auch bei Text Search nicht doppelt bezahlt.
`npm run dry-run` zeigt vor jedem Lauf eine Schätzung für beide Kostenblöcke, inklusive
was durch den Cooldown übersprungen würde.

## Rechtlicher Hinweis

Das nutzt die offizielle Google API, kein Scraping — daher kein ToS-Verstoß.
Für die Kaltakquise selbst gilt trotzdem: B2B-Telefonakquise ist mit
mutmaßlicher Einwilligung erlaubt, E-Mail-Kaltakquise an Firmen ohne
Geschäftsbeziehung ist rechtlich enger (§ 7 UWG) — die erzeugte Liste ist für
**Cold Calls** gedacht, nicht automatisch für Mail-Blasts.
