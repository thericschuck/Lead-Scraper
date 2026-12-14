// src/runScrape.js
// Die eigentliche Scraper-Pipeline (Cooldown-Check -> Geocoding -> Suche ->
// Dedupe -> Seen-Store-Filter -> Export), losgelöst von CLI/Web-UI. Wird
// sowohl von index.js (Terminal) als auch von server.js (lokale Weboberfläche)
// genutzt, damit die Logik nur an einer Stelle existiert.

const path = require("path");
const config = require("../config");
const { searchText } = require("./placesClient");
const { dedupeByPlaceId } = require("./dedupe");
const { exportToExcel } = require("./exportExcel");
const { geocodeCity } = require("./geocode");
const seenStore = require("./seenStore");
const queryLog = require("./queryLog");
const { auditLeads } = require("./websiteAudit");
const { auditDomain } = require("./leadClassify");

const PRICE_PER_1000_TEXT_SEARCH_USD = 35; // Text Search "Enterprise" SKU (Stand: developers.google.com/maps/billing-and-pricing/pricing) -
  // unser FieldMask nutzt nationalPhoneNumber/internationalPhoneNumber/websiteUri/businessStatus,
  // die schon allein die teurere Enterprise-Stufe auslösen (nicht die günstigere "Pro"-Stufe ohne
  // diese Felder) - rating/userRatingCount liegen in derselben Stufe und kosten dadurch nichts extra.
  // Vor einem großen Lauf trotzdem selbst auf der Preisseite gegenprüfen, das ändert sich.
const PRICE_PER_1000_GEOCODING_USD = 5; // Geocoding API, Stand grob - Ergebnisse werden gecacht, fällt i.d.R. nur beim ersten Lauf pro Ort an

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// Pro Lauf ein eigener Dateiname (statt config.outputFile fix zu überschreiben) -
// verhindert zum einen, dass frühere Läufe verloren gehen, zum anderen den
// EBUSY/EPERM-Fehler, wenn die vorherige Excel gerade in Excel geöffnet ist
// (Windows sperrt geöffnete Dateien exklusiv gegen Überschreiben).
function timestampedOutputPath() {
  const ext = path.extname(config.outputFile) || ".xlsx";
  const base = path.basename(config.outputFile, ext);
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const stamp =
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
  return path.join(config.outputDir, `${base}_${stamp}${ext}`);
}

/**
 * @param {{branchen: string[], staedte: string[], radiusKm: number, dryRun?: boolean, force?: boolean}} settings
 *   force: ignoriert den Cooldown und fragt jede Kombination erneut ab.
 * @param {{log: (msg: string) => void}} callbacks - log() wird pro Zeile aufgerufen
 *   (CLI schreibt sie auf stdout, Web-UI streamt sie an den Browser).
 */
async function runScrape(settings, { log }) {
  const branchen = settings.branchen;
  const staedte = settings.staedte;
  const radiusKm = settings.radiusKm;
  const dryRun = !!settings.dryRun;
  const force = !!settings.force;
  const excludeClosedBusinesses =
    settings.excludeClosedBusinesses !== undefined
      ? !!settings.excludeClosedBusinesses
      : config.excludeClosedBusinesses !== false;
  const auditNewLeads = !!settings.auditNewLeads;
  const maxPages = Math.max(1, Math.min(3, config.maxPagesPerQuery || 1));

  if (!branchen.length || !staedte.length) {
    throw new Error("Mindestens eine Branche und ein Ort werden gebraucht.");
  }

  if (!config.apiKey && !dryRun) {
    throw new Error(
      "Kein API Key gefunden. Lege eine .env Datei an (siehe .env.example) mit GOOGLE_PLACES_API_KEY=dein-key"
    );
  }

  const cooldownDays = config.queryCooldownDays;
  const qlog = queryLog.loadLog();

  // Plant vorab, welche Branche+Ort-Kombinationen wirklich neu abgefragt werden
  // müssen - eine Kombination, die innerhalb des Cooldowns schon durchsucht
  // wurde, kostet sonst unnötig echtes Geld für praktisch dieselben Ergebnisse.
  const planned = [];
  for (const branche of branchen) {
    for (const stadt of staedte) {
      const daysAgo = queryLog.daysSinceLastRun(qlog, branche, stadt, radiusKm);
      const skip = !force && daysAgo !== null && daysAgo < cooldownDays;
      planned.push({ branche, stadt, skip, daysAgo });
    }
  }

  const totalQueries = planned.length;
  const toRun = planned.filter((q) => !q.skip);
  const skippedCount = totalQueries - toRun.length;
  const staedteToGeocode = Array.from(new Set(toRun.map((q) => q.stadt)));

  // Obergrenze: jede Anfrage kann bis zu maxPages bezahlte Requests auslösen
  // (Pagination stoppt früh, wenn eine Seite nicht voll ist).
  const estSearchCostUsd = ((toRun.length * maxPages) / 1000) * PRICE_PER_1000_TEXT_SEARCH_USD;
  const estGeocodeCostUsd =
    (staedteToGeocode.length / 1000) * PRICE_PER_1000_GEOCODING_USD;

  log(`=== Lead-Scraper: Schuck Webdesign ===`);
  log(`Branchen:        ${branchen.length}`);
  log(`Orte:            ${staedte.length}`);
  log(`Umkreis pro Ort: ${radiusKm} km`);
  log(`Anfragen gesamt: ${totalQueries}`);
  log(`Seiten/Anfrage:  bis zu ${maxPages} (je 20 Treffer, jede Seite ein bezahlter Request)`);
  if (skippedCount > 0) {
    log(
      `  davon im Cooldown übersprungen: ${skippedCount} (< ${cooldownDays} Tage seit letzter Suche${
        force ? ", aber --force aktiv → wird trotzdem erneut gesucht" : ""
      })`
    );
    log(`  tatsächlich abgefragt: ${toRun.length}`);
  }
  log(
    `Geschätzte Kosten (Obergrenze): ~$${estSearchCostUsd.toFixed(2)} Text Search + ~$${estGeocodeCostUsd.toFixed(
      2
    )} Geocoding (nur bei neuen Orten, sonst gecacht) (Richtwerte, Preise auf cloud.google.com/maps-platform prüfen)`
  );

  if (dryRun) {
    log(`\n🔎 Dry-Run: Es werden KEINE echten API-Calls gemacht (auch kein Geocoding).\n`);
    for (const q of planned) {
      if (q.skip) {
        log(
          `  - "${q.branche} in ${q.stadt}" → übersprungen (vor ${Math.floor(
            q.daysAgo
          )} Tagen durchsucht, Cooldown ${cooldownDays} Tage)`
        );
      } else {
        log(`  - "${q.branche} in ${q.stadt}" (Umkreis ${radiusKm} km)`);
      }
    }
    log(`\nGesamt: ${totalQueries} Queries, davon ${toRun.length} tatsächlich. Fertig (Dry-Run).`);
    return { dryRun: true, totalQueries, toRunCount: toRun.length, skippedCount };
  }

  log("\nGeokodiere Orte …");
  const circles = {};
  for (const stadt of staedteToGeocode) {
    try {
      const { lat, lng } = await geocodeCity(stadt, config.apiKey);
      circles[stadt] = { lat, lng, radiusMeters: radiusKm * 1000 };
    } catch (err) {
      log(`  ⚠️  Geocoding fehlgeschlagen für "${stadt}": ${err.message}`);
      log(`      Suche läuft für diesen Ort ohne Umkreis-Filter weiter (nur Textstring).`);
      circles[stadt] = null;
    }
  }
  log("Geokodierung fertig.\n");

  const store = seenStore.loadStore();
  const allEntries = [];
  const searchStats = { requests: 0 };
  let done = 0;

  for (const q of planned) {
    if (q.skip) {
      log(
        `⏭  Übersprungen: "${q.branche} in ${q.stadt}" (vor ${Math.floor(
          q.daysAgo
        )} Tagen schon durchsucht)`
      );
      continue;
    }

    const query = `${q.branche} in ${q.stadt}`;
    done++;
    log(`[${done}/${toRun.length}] Suche: "${query}"`);

    try {
      const places = await searchText(
        query,
        config.apiKey,
        config.maxResultsPerQuery,
        circles[q.stadt],
        { maxPages, stats: searchStats }
      );
      for (const place of places) {
        allEntries.push({ place, branche: q.branche, stadt: q.stadt });
      }
      queryLog.record(qlog, q.branche, q.stadt, radiusKm);
    } catch (err) {
      log(`⚠️  Fehler bei "${query}": ${err.message}`);
    }

    await sleep(config.delayMsBetweenRequests);
  }

  queryLog.saveLog(qlog);

  log(`\nRohe Treffer (vor Dedupe): ${allEntries.length}`);

  const deduped = dedupeByPlaceId(allEntries);
  log(`Nach Dedupe (dieser Lauf):  ${deduped.length}`);

  const neu = [];
  let bekannt = 0;

  for (const entry of deduped) {
    const seenKey = {
      placeId: entry.place.id,
      telefon:
        entry.place.nationalPhoneNumber || entry.place.internationalPhoneNumber,
      website: entry.place.websiteUri,
    };

    if (seenStore.isSeen(store, seenKey)) {
      bekannt++;
    } else {
      neu.push(entry);
    }
    seenStore.record(store, seenKey);
  }

  store.runs += 1;
  seenStore.saveStore(store);

  log(`Bereits bekannt (übersprungen): ${bekannt}`);
  log(`Neu:                            ${neu.length}`);

  // Qualitätsfilter: wirkt nur auf den Export, der Seen-Store oben hat alle
  // gefundenen Treffer schon als "gesehen" vermerkt (Cross-Run-Dedupe bleibt
  // unabhängig davon, was hier rausgefiltert wird).
  const qualified = neu.filter((entry) => {
    const p = entry.place;
    if (
      excludeClosedBusinesses &&
      (p.businessStatus === "CLOSED_PERMANENTLY" ||
        p.businessStatus === "CLOSED_TEMPORARILY")
    ) {
      return false;
    }
    return true;
  });
  const gefiltert = neu.length - qualified.length;
  if (gefiltert > 0) {
    log(`Durch Qualitätsfilter raus:    ${gefiltert} (geschlossen)`);
  }

  // Optional: KI-Analyse der eigenen Websites (kostet Anthropic-Tokens, daher
  // nur auf Wunsch und gedeckelt). Ergebnisse landen im Audit-Cache und von
  // dort automatisch im Export (leadEnrich.js).
  if (auditNewLeads) {
    const candidates = qualified
      .filter((e) => auditDomain(e.place.websiteUri))
      .sort((a, b) => (b.place.userRatingCount || 0) - (a.place.userRatingCount || 0))
      .slice(0, config.maxAuditsPerRun)
      .map((e) => ({
        website: e.place.websiteUri,
        firma: e.place.displayName?.text,
        branche: (e.branchen || [e.branche]).join(", "),
        stadt: e.stadt,
      }));
    log(`
KI-Analyse: ${candidates.length} Websites (Limit ${config.maxAuditsPerRun}) …`);
    try {
      let n = 0;
      const stats = await auditLeads(candidates, (r) => {
        n++;
        const a = r.audit;
        log(
          `  [${n}/${candidates.length}] ${r.domain}: ` +
            (a.failed && !a.unreachable
              ? `Fehler (${a.error})`
              : `Relaunch-Bedarf ${a.relaunchBedarf}/10${r.cached ? " (aus Cache)" : ""}`)
        );
      });
      log(`KI-Analyse fertig: ${stats.done} neu, ${stats.cached} aus Cache, ${stats.failed} Fehler.`);
    } catch (err) {
      log(`⚠️  KI-Analyse abgebrochen: ${err.message} (Export läuft ohne weiter)`);
    }
  }

  const outputPath = timestampedOutputPath();
  await exportToExcel(qualified, outputPath);

  log(`\n✅ Fertig! Neue Leads geschrieben nach: ${outputPath}`);
  log(`   Seen-Store aktualisiert (${seenStore.STORE_FILE}), Lauf #${store.runs}.`);

  return {
    dryRun: false,
    totalQueries,
    skippedCount,
    rawCount: allEntries.length,
    dedupedCount: deduped.length,
    neuCount: neu.length,
    qualifiedCount: qualified.length,
    bekanntCount: bekannt,
    outputPath,
  };
}

module.exports = { runScrape };
