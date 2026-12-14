// src/auditStore.js
// Cache der KI-Website-Audits (data/website-audits.json), pro Domain. Spart
// bezahlte Doppel-Analysen: dieselbe Domain wird innerhalb von
// config.auditCacheDays nicht erneut analysiert (Fehlschläge kürzer, siehe
// FAILED_TTL_DAYS), außer mit force.

const path = require("path");
const config = require("../config");
const { load, save } = require("./jsonStore");

const FILE = path.join("data", "website-audits.json");
const DAY_MS = 24 * 60 * 60 * 1000;
const FAILED_TTL_DAYS = 3;

function loadAudits() {
  return load(FILE, {});
}

function saveAudits(audits) {
  save(FILE, audits);
}

/** Liefert das gecachte Audit oder null, wenn keins da / abgelaufen ist. */
function getFresh(audits, domain) {
  const a = audits[domain];
  if (!a || !a.auditedAt) return null;
  // Technische Fehler (API-Key, Netz, Playwright) nie als Cache-Treffer werten -
  // sonst blockiert ein einmaliger Fehler jeden erneuten Versuch. Nur "tote
  // Website"-Ergebnisse (unreachable) sind echte, kurz gecachte Befunde.
  if (a.failed && !a.unreachable) return null;
  const ttl = a.failed ? FAILED_TTL_DAYS : config.auditCacheDays;
  const ageDays = (Date.now() - new Date(a.auditedAt).getTime()) / DAY_MS;
  return ageDays < ttl ? a : null;
}

module.exports = { FILE, loadAudits, saveAudits, getFresh };
