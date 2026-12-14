// config.js
// Zentrale Steuerung. Branchen und Städte hier anpassen, kein Code-Change nötig.

module.exports = {
  // Suchbegriffe wie sie bei Google Places Text Search funktionieren.
  // Tipp: "<Branche> in <Stadt>" performt besser als nur der Branchenname.
  branchen: [
    "Elektriker",
    "Sanitär Heizung Klima Betrieb",
    "Malerbetrieb",
    "Dachdecker",
    "Tischlerei",
    "Parkettleger",
    "Fliesenleger",
    "Unternehmensberatung",
    "Business Coach",
    "Immobilienmakler",
  ],

  // Deutschlandweite Abdeckung: Top-Städte je Bundesland (alle 16 Länder),
  // plus die ursprüngliche Rhein-Main/Untermain-Region (Kernmarkt) im Detail.
  // Kein Konkurrenz-Ausschluss mehr (Frankfurt/Wiesbaden etc. bewusst drin) -
  // das war eine lokale Positionierungs-Entscheidung, die deutschlandweit
  // nicht mehr greift.
  staedte: [
    // Rhein-Main / Untermain (Kernmarkt, fein aufgelöst)
    "Obernburg am Main",
    "Aschaffenburg",
    "Miltenberg",
    "Alzenau",
    "Großostheim",
    "Seligenstadt",
    "Babenhausen",
    "Groß-Umstadt",
    "Erlenbach am Main",
    "Klingenberg am Main",
    "Wörth am Main",
    "Hanau",

    // Baden-Württemberg
    "Stuttgart",
    "Mannheim",
    "Karlsruhe",
    "Freiburg im Breisgau",
    "Heilbronn",
    "Ulm",
    "Reutlingen",

    // Bayern
    "München",
    "Nürnberg",
    "Augsburg",
    "Würzburg",
    "Regensburg",
    "Ingolstadt",
    "Fürth",
    "Erlangen",
    "Bamberg",

    // Berlin
    "Berlin",

    // Brandenburg
    "Potsdam",
    "Cottbus",
    "Frankfurt (Oder)",

    // Bremen
    "Bremen",
    "Bremerhaven",

    // Hamburg
    "Hamburg",

    // Hessen
    "Frankfurt am Main",
    "Wiesbaden",
    "Kassel",
    "Darmstadt",
    "Offenbach am Main",

    // Mecklenburg-Vorpommern
    "Rostock",
    "Schwerin",
    "Neubrandenburg",

    // Niedersachsen
    "Hannover",
    "Braunschweig",
    "Osnabrück",
    "Oldenburg",
    "Göttingen",
    "Wolfsburg",

    // Nordrhein-Westfalen
    "Köln",
    "Düsseldorf",
    "Dortmund",
    "Essen",
    "Duisburg",
    "Bochum",
    "Wuppertal",
    "Bielefeld",
    "Bonn",
    "Münster",

    // Rheinland-Pfalz
    "Mainz",
    "Ludwigshafen am Rhein",
    "Koblenz",
    "Trier",
    "Kaiserslautern",

    // Saarland
    "Saarbrücken",
    "Neunkirchen",

    // Sachsen
    "Leipzig",
    "Dresden",
    "Chemnitz",
    "Zwickau",

    // Sachsen-Anhalt
    "Magdeburg",
    "Halle (Saale)",
    "Dessau-Roßlau",

    // Schleswig-Holstein
    "Kiel",
    "Lübeck",
    "Flensburg",

    // Thüringen
    "Erfurt",
    "Jena",
    "Gera",
  ],

  // Places API (New) Textsuche-Endpoint
  apiUrl: "https://places.googleapis.com/v1/places:searchText",

  // Wie viele Ergebnisse max. pro Branche+Stadt-Kombination (API-Limit ist 20 pro Request ohne Pagination)
  maxResultsPerQuery: 20,

  // Kurze Pause zwischen Requests (ms), um nicht ans Rate Limit zu stoßen
  delayMsBetweenRequests: 150,

  // Echter Umkreis (km) um den geokodierten Ortsmittelpunkt, der pro Ort an
  // die Places API mitgegeben wird (locationRestriction circle) - genauer
  // als sich nur auf den Textstring "<Branche> in <Ort>" zu verlassen.
  // Überschreibbar im interaktiven Wizard (npm run interactive).
  defaultRadiusKm: 15,

  // Verhindert unnötige, bezahlte Doppel-Anfragen: dieselbe Branche+Ort-
  // Kombination wird innerhalb dieser Anzahl Tage nicht erneut bei Google
  // gesucht (data/query-log.json) - Firmendaten ändern sich nicht schnell
  // genug, um bei jedem Testlauf erneut dafür zu bezahlen. Mit --force (CLI)
  // bzw. "Cooldown ignorieren" (Web-UI) pro Lauf übersteuerbar.
  queryCooldownDays: 30,

  // Qualitätsfilter, angewendet auf die "neu"-Liste kurz vor dem Excel-Export
  // (in src/runScrape.js) - betrifft NUR was exportiert wird, nicht was als
  // "gesehen" im Seen-Store landet (die Cross-Run-Dedupe bleibt unverändert
  // auf allen gefundenen Treffern). Pro Lauf über --include-closed (CLI)
  // bzw. die Web-UI-Felder übersteuerbar.
  //
  // Kein Mindest-Bewertungsfilter mehr - stattdessen wird in der Web-UI
  // direkt nach Bewertungsanzahl sortiert (server.js, thRating).

  // Betriebe mit businessStatus CLOSED_PERMANENTLY/CLOSED_TEMPORARILY aus dem
  // Export ausschließen (Places API findet sie weiterhin, sie sind einfach
  // keine sinnvollen Cold-Call-Ziele).
  excludeClosedBusinesses: true,

  // Pagination: Text Search (New) liefert pro Seite max. 20 Treffer und
  // insgesamt max. 60 (3 Seiten). Jede weitere Seite ist ein eigener,
  // bezahlter Request - 1 = altes Verhalten (nur die ersten 20).
  maxPagesPerQuery: 3,

  apiKey: process.env.GOOGLE_PLACES_API_KEY,

  // ── KI-Website-Analyse (src/websiteAudit.js) ──────────────────────────
  // Playwright öffnet die EIGENE Website eines Leads (Desktop + Mobil),
  // Claude bewertet Screenshots + Text. Key über .env (ANTHROPIC_API_KEY).
  anthropicApiKey: process.env.ANTHROPIC_API_KEY,
  // Nur nötig, wenn der Key keinem Workspace zugeordnet ist (Fehler "API key is
  // not scoped to a workspace"): ID des Workspaces, wird als Header
  // anthropic-workspace-id mitgeschickt. Alternativ einen Workspace-Key anlegen.
  anthropicWorkspaceId: process.env.ANTHROPIC_WORKSPACE_ID,
  auditModel: "claude-sonnet-5-5",
  // Gleichzeitig offene Browser-Seiten (jede ist speicherhungrig).
  auditConcurrency: 2,
  // Dieselbe Domain wird so lange nicht erneut (bezahlt) analysiert.
  auditCacheDays: 90,
  // Obergrenze KI-Analysen pro Scrape-Lauf mit "KI-Analyse neuer Leads"
  // (die teuersten Kandidaten - meiste Bewertungen - kommen zuerst dran).
  maxAuditsPerRun: 25,
  // Obergrenze pro Klick in der Web-UI.
  maxAuditsPerRequest: 30,

  // Master-Akquise-Datei, aus der seedFromMaster.js bereits bekannte
  // Kontakte (Telefon/Website) einmalig in den Seen-Store importiert.
  masterAkquiseFile: "Schuck_Webdesign_Akquise (1).xlsx",

  outputDir: "output",
  outputFile: "leads.xlsx",
};
