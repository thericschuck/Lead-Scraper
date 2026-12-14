// src/websiteCheck.js
// Leichter technischer Gesundheitscheck für die Website EINES Leads: ein
// eigener HTTP-Request an die von der Places API gelieferte website-URL
// selbst - kein Scraping fremder Plattformen, nur der öffentliche Auftritt
// der Firma, die man sowieso anrufen würde. Liefert eine grobe Ampel-
// Einschätzung (erreichbar? schnell? mobilfreundlich? wirkt wie Park-/
// Baustellenseite?), keine Design-Bewertung - das bleibt Einschätzungssache
// beim Anschauen. Nutzt das vorhandene node-fetch, keine neue Library.

const fetch = require("node-fetch");

const TIMEOUT_MS = 8000;

// Typische Signalwörter für Parkseiten, Domain-Verkaufsseiten oder
// unfertige "Baustelle"-Platzhalter - wer sowas noch stehen hat, hat
// höchstwahrscheinlich Bedarf.
const PARKED_PATTERNS = [
  /domain.{0,20}(is for sale|zum verkauf)/i,
  /this domain (is parked|may be for sale)/i,
  /index of \//i,
  /apache2 (ubuntu )?default page/i,
  /(this site can.?t be reached|diese website ist nicht erreichbar)/i,
  /coming soon/i,
  /diese (webseite|seite) (befindet sich noch )?im aufbau/i,
  // Bewusst KEIN bloßes "Baustelle" - das Wort kommt in der Zielbranche
  // (Dachdecker, Elektriker, Sanitär, Maler ...) auch in ganz normaler
  // Website-Copy vor ("Baustelle" = Bauprojekt, nicht "under construction").
];

/**
 * Prüft eine einzelne Website und gibt eine grobe Einschätzung zurück.
 * verdict: "gut" | "unklar" | "schlecht" | "nicht erreichbar"
 */
async function checkWebsite(url) {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      timeout: TIMEOUT_MS,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; SchuckLeadScraper/1.0)" },
    });
    const ms = Date.now() - started;

    if (!res.ok) {
      return { url, verdict: "nicht erreichbar", statusCode: res.status, ms, reason: `HTTP ${res.status}` };
    }

    const html = await res.text();
    const bytes = Buffer.byteLength(html, "utf8");
    const hasViewportMeta = /<meta[^>]+name=["']viewport["']/i.test(html);
    const looksParked = PARKED_PATTERNS.some((re) => re.test(html));

    if (looksParked) {
      return { url, verdict: "schlecht", statusCode: res.status, ms, bytes, reason: "wirkt wie Park-/Baustellenseite" };
    }

    const reasons = [];
    let score = 0;
    if (hasViewportMeta) score++; else reasons.push("kein Mobile-Viewport-Tag");
    if (ms < 2500) score++; else reasons.push(`langsame Antwort (${ms}ms)`);
    if (bytes > 2000) score++; else reasons.push(`sehr kleine Seite (${bytes} Bytes)`);

    const verdict = score >= 3 ? "gut" : score >= 1 ? "unklar" : "schlecht";
    return {
      url, verdict, statusCode: res.status, ms, bytes, hasViewportMeta,
      reason: reasons.join(", ") || "erreichbar, schnell, mobilfreundlich",
    };
  } catch (err) {
    return { url, verdict: "nicht erreichbar", ms: Date.now() - started, reason: friendlyErrorReason(err) };
  }
}

function friendlyErrorReason(err) {
  const code = err.code || (err.type === "request-timeout" ? "TIMEOUT" : "");
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "Domain nicht auffindbar (existiert vermutlich nicht mehr)";
  if (code === "ECONNREFUSED") return "Verbindung abgelehnt (Server nicht erreichbar)";
  if (code === "ECONNRESET") return "Verbindung abgebrochen";
  if (code === "TIMEOUT" || /timeout/i.test(err.message)) return `Zeitüberschreitung (>${TIMEOUT_MS / 1000}s keine Antwort)`;
  if (/certificate|ssl|tls/i.test(err.message)) return "SSL-Zertifikat-Problem";
  return err.message;
}

/**
 * Prüft mehrere Websites mit begrenzter Nebenläufigkeit (Standard: 5
 * gleichzeitig, um weder die eigene Leitung noch die Zielserver zu
 * überlasten). Ruft onResult für jedes fertige Ergebnis auf - Reihenfolge
 * ist nicht garantiert, damit der Aufrufer live streamen kann statt auf
 * die komplette Liste zu warten.
 */
async function checkWebsites(urls, onResult, concurrency = 5, shouldStop = () => false) {
  const queue = [...urls];

  async function worker() {
    while (queue.length && !shouldStop()) {
      const url = queue.shift();
      const result = await checkWebsite(url);
      onResult(result);
    }
  }

  const workerCount = Math.max(1, Math.min(concurrency, urls.length));
  await Promise.all(Array.from({ length: workerCount }, worker));
}

module.exports = { checkWebsite, checkWebsites };
