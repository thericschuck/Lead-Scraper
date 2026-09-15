// src/queryLog.js
// Verhindert unnötige, bezahlte API-Anfragen: merkt sich pro Branche+Ort+Radius,
// wann zuletzt gesucht wurde (data/query-log.json, JSON, keine Datenbank).
// Innerhalb des Cooldowns (config.queryCooldownDays) wird dieselbe Kombination
// nicht erneut abgefragt - Google-Firmendaten ändern sich nicht schnell genug,
// um bei jedem Testlauf erneut dafür zu bezahlen. Mit --force (CLI) bzw. der
// "Cooldown ignorieren"-Option (Web-UI) lässt sich das pro Lauf übersteuern.

const fs = require("fs");
const path = require("path");

const LOG_FILE = path.join("data", "query-log.json");
const DAY_MS = 24 * 60 * 60 * 1000;

function loadLog() {
  try {
    return JSON.parse(fs.readFileSync(LOG_FILE, "utf8"));
  } catch {
    return {};
  }
}

function saveLog(log) {
  fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
  fs.writeFileSync(LOG_FILE, JSON.stringify(log, null, 2));
}

function key(branche, stadt, radiusKm) {
  return `${branche}|||${stadt}|||${radiusKm}`;
}

/** Alter der letzten Suche für diese Kombination in Tagen, oder null wenn noch nie gesucht. */
function daysSinceLastRun(log, branche, stadt, radiusKm) {
  const ts = log[key(branche, stadt, radiusKm)];
  if (!ts) return null;
  return (Date.now() - ts) / DAY_MS;
}

function isOnCooldown(log, branche, stadt, radiusKm, cooldownDays) {
  const age = daysSinceLastRun(log, branche, stadt, radiusKm);
  return age !== null && age < cooldownDays;
}

function record(log, branche, stadt, radiusKm) {
  log[key(branche, stadt, radiusKm)] = Date.now();
}

module.exports = { LOG_FILE, loadLog, saveLog, isOnCooldown, daysSinceLastRun, record };
