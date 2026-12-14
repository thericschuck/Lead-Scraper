// src/jsonStore.js
// Winziger Helfer für die persistenten JSON-Dateien in data/ (Audit-Cache,
// Anruf-Status): Laden mit Fallback, atomar Speichern (erst .tmp, dann
// umbenennen), damit ein Abbruch mitten im Schreiben die Datei nicht zerstört.

const fs = require("fs");
const path = require("path");

function load(file, fallback = {}) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function save(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

module.exports = { load, save };
