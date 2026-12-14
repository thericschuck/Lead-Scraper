// src/callStore.js
// Anruf-Status pro Lead (data/call-status.json): Status + Notiz. Schlüssel ist
// leadKey() (Telefon/Domain), nicht die Excel-Datei - der Status bleibt also
// erhalten, egal in welchem Lauf/Export der Lead auftaucht.

const path = require("path");
const { load, save } = require("./jsonStore");

const FILE = path.join("data", "call-status.json");

const STATUSES = [
  "Neu",
  "Nicht erreicht",
  "Angerufen",
  "Interesse",
  "Termin",
  "Wiedervorlage",
  "Kein Interesse",
];

function loadCalls() {
  return load(FILE, {});
}

function setCall(key, { status, notiz }) {
  if (!key) throw new Error("Lead-Schlüssel fehlt.");
  if (status !== undefined && !STATUSES.includes(status)) {
    throw new Error(`Unbekannter Status: ${status}`);
  }
  const calls = loadCalls();
  const prev = calls[key] || {};
  const next = {
    status: status !== undefined ? status : prev.status || "Neu",
    notiz: notiz !== undefined ? String(notiz).slice(0, 2000) : prev.notiz || "",
    updatedAt: new Date().toISOString(),
  };
  calls[key] = next;
  save(FILE, calls);
  return next;
}

module.exports = { FILE, STATUSES, loadCalls, setCall };
