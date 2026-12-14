// src/seenStore.js
// Persistenter, lokaler "Seen-Store" (eine JSON-Datei, keine Datenbank).
// Merkt sich über Läufe hinweg, welche Firmen (per place_id und normalisierter
// Telefonnummer/Website) schon mal gefunden wurden. Ein erneuter Lauf meldet
// dadurch nur noch wirklich neue Leads - auch gegenüber der Akquise-Master-
// Datei, sobald die einmal per seedFromMaster.js importiert wurde.

const fs = require("fs");
const path = require("path");
const { normalizePhone, normalizeWebsite } = require("./matchAkquise");
const { classifyWebsite } = require("./leadClassify");

// Facebook-/Instagram-/Branchenbuch-URLs werden von normalizeWebsite auf die
// Plattform-Domain gekürzt ("facebook.com") - als Schlüssel würde dann die
// ERSTE Firma mit Facebook-Seite alle weiteren als "bekannt" ausblenden.
// Deshalb zählt die Website nur bei einer eigenen Domain.
function ownDomain(website) {
  return classifyWebsite(website) === "eigene" ? normalizeWebsite(website) : null;
}

const STORE_FILE = path.join("data", "seen-leads.json");

function loadStore() {
  try {
    const raw = JSON.parse(fs.readFileSync(STORE_FILE, "utf8"));
    return {
      placeIds: new Set(raw.placeIds || []),
      phones: new Set(raw.phones || []),
      websites: new Set(raw.websites || []),
      runs: raw.runs || 0,
    };
  } catch {
    return {
      placeIds: new Set(),
      phones: new Set(),
      websites: new Set(),
      runs: 0,
    };
  }
}

function saveStore(store) {
  fs.mkdirSync(path.dirname(STORE_FILE), { recursive: true });
  fs.writeFileSync(
    STORE_FILE,
    JSON.stringify(
      {
        placeIds: Array.from(store.placeIds),
        phones: Array.from(store.phones),
        websites: Array.from(store.websites),
        runs: store.runs,
        lastRun: new Date().toISOString(),
      },
      null,
      2
    )
  );
}

/** Prüft, ob ein Place (place_id, Telefon, Website) schon bekannt ist. */
function isSeen(store, { placeId, telefon, website }) {
  if (placeId && store.placeIds.has(placeId)) return true;
  const p = normalizePhone(telefon);
  if (p && store.phones.has(p)) return true;
  const w = ownDomain(website);
  if (w && store.websites.has(w)) return true;
  return false;
}

/** Trägt einen Place als "gesehen" ein. */
function record(store, { placeId, telefon, website }) {
  if (placeId) store.placeIds.add(placeId);
  const p = normalizePhone(telefon);
  if (p) store.phones.add(p);
  const w = ownDomain(website);
  if (w) store.websites.add(w);
}

/** Importiert bekannte Kontakte (z.B. aus der Akquise-Master-Datei) in den Store. */
function mergeKnownContacts(store, known) {
  for (const p of known.knownPhones) store.phones.add(p);
  for (const w of known.knownWebsites) store.websites.add(w);
}

module.exports = {
  STORE_FILE,
  loadStore,
  saveStore,
  isSeen,
  record,
  mergeKnownContacts,
};
