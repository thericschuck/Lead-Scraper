// src/exportExcel.js
const ExcelJS = require("exceljs");
const path = require("path");
const fs = require("fs");
const { statusLabel } = require("./leadClassify");
const { enrichRows } = require("./leadEnrich");

const HEADER = [
  { header: "Firma", key: "firma", width: 32 },
  { header: "Branche(n)", key: "branchen", width: 28 },
  { header: "Google-Kategorie", key: "kategorie", width: 26 },
  { header: "Stadt (Suchkontext)", key: "stadt", width: 20 },
  { header: "Adresse", key: "adresse", width: 38 },
  { header: "Telefon", key: "telefon", width: 18 },
  { header: "Website", key: "website", width: 32 },
  { header: "Google Maps", key: "googleMaps", width: 16 },
  { header: "Google Rating", key: "rating", width: 14, style: { numFmt: "0.0" } },
  { header: "Anzahl Bewertungen", key: "ratingCount", width: 18, style: { numFmt: "0" } },
  { header: "Status", key: "status", width: 18 },
  { header: "Eröffnet demnächst", key: "eroeffnung", width: 20 },
  // Ab hier: Anreicherung (Prio-Score, KI-Analyse, Anruf-Status). Bewusst am
  // Ende angehängt, damit ältere Exporte mit nur 12 Spalten lesbar bleiben.
  { header: "Prio-Score", key: "prio", width: 12, style: { numFmt: "0" } },
  { header: "KI: Relaunch-Bedarf (1-10)", key: "kiScore", width: 18, style: { numFmt: "0" } },
  { header: "KI: Schwächen", key: "kiSchwaechen", width: 60 },
  { header: "KI: Gesprächsaufhänger", key: "kiAufhaenger", width: 60 },
  { header: "KI: Angebots-Ansätze", key: "kiAngebot", width: 50 },
  { header: "Ansprechpartner (Impressum)", key: "ansprechpartner", width: 26 },
  { header: "Anruf-Status", key: "anrufStatus", width: 16 },
  { header: "Notiz", key: "notiz", width: 36 },
];

// Spalten, die als Zahl/Kurzwert eher zentriert als linksbündig wirken.
const CENTERED_KEYS = new Set(["googleMaps", "rating", "ratingCount", "status", "eroeffnung", "prio", "kiScore", "anrufStatus"]);

const THIN_BORDER = { style: "thin", color: { argb: "FFD9DDE3" } };
const CELL_BORDER = {
  top: THIN_BORDER,
  left: THIN_BORDER,
  bottom: THIN_BORDER,
  right: THIN_BORDER,
};
const ZEBRA_FILL = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFF4F6F8" },
};

function cellAlignment(key) {
  return CENTERED_KEYS.has(key)
    ? { horizontal: "center", vertical: "middle" }
    : { vertical: "middle" };
}

function styleHeader(sheet) {
  sheet.columns = HEADER;
  const headerRow = sheet.getRow(1);
  headerRow.height = 20;
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF1E2A38" },
  };
  headerRow.eachCell((cell, colNumber) => {
    cell.border = CELL_BORDER;
    cell.alignment = cellAlignment(HEADER[colNumber - 1]?.key);
  });
  sheet.autoFilter = {
    from: "A1",
    to: `${String.fromCharCode(64 + HEADER.length)}1`,
  };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
}

// Zebra-Streifen, Zellränder, Zentrierung der Zahlenspalten und konsistente
// Zeilenhöhe - läuft nach addRows(), weil erst dann sheet.rowCount stimmt.
function styleDataRows(sheet) {
  for (let i = 2; i <= sheet.rowCount; i++) {
    const row = sheet.getRow(i);
    row.height = 18;
    const isEven = i % 2 === 0;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.border = CELL_BORDER;
      cell.alignment = cellAlignment(HEADER[colNumber - 1]?.key);
      if (isEven) cell.fill = ZEBRA_FILL;
    });
  }
}

// Sortiert absteigend nach Prio-Score (siehe leadScore.js), bei Gleichstand
// nach Anzahl Bewertungen (etablierte Firmen zuerst, gleiche Konvention wie
// dedupe.js) und Rating/Firmenname als weitere Tiebreaker.
function sortByPrio(rows) {
  return [...rows].sort((a, b) => {
    const prioDiff = (b.prio || 0) - (a.prio || 0);
    if (prioDiff !== 0) return prioDiff;
    const countDiff = (Number(b.ratingCount) || 0) - (Number(a.ratingCount) || 0);
    if (countDiff !== 0) return countDiff;
    const ratingDiff = (Number(b.rating) || 0) - (Number(a.rating) || 0);
    if (ratingDiff !== 0) return ratingDiff;
    return String(a.firma || "").localeCompare(String(b.firma || ""));
  });
}

// openingDate ist nur bei businessStatus FUTURE_OPENING befüllt (bald
// eröffnende Firma, noch nicht regulär in Betrieb) - siehe placesClient.js.
function formatOpeningDate(d) {
  if (!d || !d.year) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.day)}.${pad(d.month)}.${d.year}`;
}

function toRow(entry) {
  const p = entry.place;
  const website = p.websiteUri || "";
  const googleMapsUri = p.googleMapsUri || "";
  return {
    firma: p.displayName?.text || "(kein Name)",
    branchen: (entry.branchen || [entry.branche]).join(", "),
    kategorie: p.primaryTypeDisplayName?.text || "",
    stadt: entry.stadt,
    adresse: p.formattedAddress || "",
    telefon: p.nationalPhoneNumber || p.internationalPhoneNumber || "",
    website: website ? { text: website, hyperlink: website } : "",
    googleMaps: googleMapsUri ? { text: "Karte öffnen", hyperlink: googleMapsUri } : "",
    rating: p.rating || "",
    ratingCount: p.userRatingCount || 0,
    status: statusLabel(website),
    eroeffnung: formatOpeningDate(p.openingDate),
  };
}

// Flacht eine angereicherte Zeile (leadEnrich.js) für die Excel-Spalten ab.
function toSheetRow(r) {
  const a = r.audit;
  return {
    ...r,
    kiScore: a && Number.isFinite(a.relaunchBedarf) ? a.relaunchBedarf : "",
    kiSchwaechen: a && a.schwaechen ? a.schwaechen.join(" • ") : "",
    kiAufhaenger: a && a.aufhaenger ? a.aufhaenger : "",
    kiAngebot: a && a.angebot ? a.angebot.join(" • ") : "",
    ansprechpartner: (a && a.ansprechpartner) || r.ansprechpartner || "",
  };
}

/**
 * Baut die Arbeitsmappe aus bereits angereicherten Zeilen (enrichRows):
 * "Ohne Website (Prio)" (keine Website ODER nur Social/Verzeichnis), "Mit
 * Website" und ein Übersichts-Sheet - jeweils nach Prio-Score sortiert.
 */
function buildWorkbook(rows) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Schuck Webdesign - Lead Scraper";
  workbook.created = new Date();

  const ohneWebsite = sortByPrio(rows.filter((r) => r.status !== "Hat Website"));
  const mitWebsite = sortByPrio(rows.filter((r) => r.status === "Hat Website"));

  const sheetOhne = workbook.addWorksheet("Ohne Website (Prio)");
  styleHeader(sheetOhne);
  sheetOhne.addRows(ohneWebsite.map(toSheetRow));
  styleDataRows(sheetOhne);

  const sheetMit = workbook.addWorksheet("Mit Website");
  styleHeader(sheetMit);
  sheetMit.addRows(mitWebsite.map(toSheetRow));
  styleDataRows(sheetMit);

  const keine = rows.filter((r) => r.status === "KEINE Website").length;
  const social = rows.filter((r) => r.status === "Nur Social/Verzeichnis").length;
  const analysiert = rows.filter((r) => r.audit && Number.isFinite(r.audit.relaunchBedarf)).length;

  const summary = workbook.addWorksheet("Übersicht");
  summary.columns = [
    { header: "Kennzahl", key: "k", width: 30 },
    { header: "Wert", key: "v", width: 20 },
  ];
  summary.getRow(1).font = { bold: true };
  summary.addRows([
    { k: "Gesamt gefundene Firmen", v: rows.length },
    { k: "Ohne Website (komplett)", v: keine },
    { k: "Nur Social-Media/Verzeichnis", v: social },
    { k: "Mit eigener Website", v: mitWebsite.length },
    { k: "Davon KI-analysiert", v: analysiert },
    { k: "Erstellt am", v: new Date().toLocaleString("de-DE") },
  ]);
  return workbook;
}

/** Schreibt neue Treffer (rohe Places-Einträge) als Excel-Datei. */
async function exportToExcel(entries, outputPath) {
  const rows = enrichRows(entries.map(toRow));
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  await buildWorkbook(rows).xlsx.writeFile(outputPath);
}

/** Excel als Buffer aus angereicherten Zeilen (Web-UI: Export mit Stand von KI/Anrufen). */
async function exportRowsToBuffer(rows) {
  return buildWorkbook(rows).xlsx.writeBuffer();
}

/**
 * Liest eine zuvor mit exportToExcel geschriebene Datei wieder ein (Sheets
 * "Ohne Website (Prio)" + "Mit Website") und gibt sie als Array von Row-
 * Objekten zurück - dieselbe Form, die toRow() liefert. Genutzt von der
 * Web-UI, damit /leads.json auch ohne einen frischen Lauf im selben
 * Prozess den zuletzt exportierten Stand zeigen kann (die Datei ist die
 * Quelle der Wahrheit, kein separater In-Memory-Zustand nötig).
 */
async function readLeadsFromExcel(filePath) {
  if (!fs.existsSync(filePath)) return [];

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);

  const keys = HEADER.map((h) => h.key);
  const rows = [];

  for (const sheetName of ["Ohne Website (Prio)", "Mit Website"]) {
    const sheet = workbook.getWorksheet(sheetName);
    if (!sheet) continue;

    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return; // Header-Zeile
      const values = row.values; // 1-indexiert, values[0] ist leer
      const entry = {};
      keys.forEach((key, i) => {
        // Website/Google Maps stehen als Hyperlink-Objekt ({text, hyperlink})
        // in der Zelle - die echte URL (hyperlink) ist der nützlichere Wert,
        // "Karte öffnen" o.ä. als reiner Anzeigetext wäre für Konsumenten nutzlos.
        const raw = values[i + 1];
        entry[key] =
          raw && typeof raw === "object" ? raw.hyperlink ?? raw.text ?? "" : raw ?? "";
      });
      rows.push(entry);
    });
  }

  return rows;
}

module.exports = { exportToExcel, exportRowsToBuffer, toRow, readLeadsFromExcel };
