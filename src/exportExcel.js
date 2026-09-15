// src/exportExcel.js
const ExcelJS = require("exceljs");
const path = require("path");
const fs = require("fs");

const HEADER = [
  { header: "Firma", key: "firma", width: 32 },
  { header: "Branche(n)", key: "branchen", width: 28 },
  { header: "Stadt (Suchkontext)", key: "stadt", width: 20 },
  { header: "Adresse", key: "adresse", width: 38 },
  { header: "Telefon", key: "telefon", width: 18 },
  { header: "Website", key: "website", width: 32 },
  { header: "Google Rating", key: "rating", width: 12 },
  { header: "Anzahl Bewertungen", key: "ratingCount", width: 16 },
  { header: "Status", key: "status", width: 20 },
  { header: "Call-Status", key: "callStatus", width: 16 },
  { header: "Notizen", key: "notizen", width: 40 },
];

function styleSheet(sheet) {
  sheet.columns = HEADER;
  sheet.getRow(1).font = { bold: true };
  sheet.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF1E2A38" },
  };
  sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sheet.autoFilter = {
    from: "A1",
    to: `${String.fromCharCode(64 + HEADER.length)}1`,
  };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
}

function toRow(entry) {
  const p = entry.place;
  return {
    firma: p.displayName?.text || "(kein Name)",
    branchen: (entry.branchen || [entry.branche]).join(", "),
    stadt: entry.stadt,
    adresse: p.formattedAddress || "",
    telefon: p.nationalPhoneNumber || p.internationalPhoneNumber || "",
    website: p.websiteUri || "",
    rating: p.rating || "",
    ratingCount: p.userRatingCount || 0,
    status: p.websiteUri ? "Hat Website" : "KEINE Website",
    callStatus: "Offen",
    notizen: "",
  };
}

/**
 * Schreibt zwei Sheets: "Ohne Website" (Prio) und "Mit Website".
 * Plus ein Übersichts-Sheet mit Zusammenfassung.
 */
async function exportToExcel(entries, outputPath) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Schuck Webdesign - Lead Scraper";
  workbook.created = new Date();

  const ohneWebsite = entries.filter((e) => !e.place.websiteUri);
  const mitWebsite = entries.filter((e) => e.place.websiteUri);

  const sheetOhne = workbook.addWorksheet("Ohne Website (Prio)");
  styleSheet(sheetOhne);
  sheetOhne.addRows(ohneWebsite.map(toRow));

  const sheetMit = workbook.addWorksheet("Mit Website");
  styleSheet(sheetMit);
  sheetMit.addRows(mitWebsite.map(toRow));

  const summary = workbook.addWorksheet("Übersicht");
  summary.columns = [
    { header: "Kennzahl", key: "k", width: 30 },
    { header: "Wert", key: "v", width: 20 },
  ];
  summary.getRow(1).font = { bold: true };
  summary.addRows([
    { k: "Gesamt gefundene Firmen", v: entries.length },
    { k: "Ohne Website", v: ohneWebsite.length },
    { k: "Mit Website", v: mitWebsite.length },
    { k: "Erstellt am", v: new Date().toLocaleString("de-DE") },
  ]);

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  await workbook.xlsx.writeFile(outputPath);
}

module.exports = { exportToExcel, toRow };
