// src/matchAkquise.js
// Vergleicht neu gescrapte Leads gegen die bestehende Akquise-Master-Datei,
// um bereits bekannte Firmen (schon angerufen / im Funnel) rauszufiltern.
// Abgleich über normalisierte Telefonnummer und normalisierte Website-Domain,
// damit reine Formatierungsunterschiede (Leerzeichen, "0" vs "+49", www., ...)
// nicht zu unnötigen Doppel-Anrufen führen.

const ExcelJS = require("exceljs");

// Sheets in der Master-Datei, die "schon bekannte" Firmen enthalten können.
const RELEVANT_SHEETS = ["Akquise", "Quali-Calls", "Sales-Calls", "Kunden"];

function normalizePhone(raw) {
  if (!raw) return null;
  let digits = String(raw).replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("0") && !digits.startsWith("49")) {
    digits = "49" + digits.slice(1);
  }
  return digits;
}

function normalizeWebsite(raw) {
  if (!raw) return null;
  let text = raw;
  if (typeof raw === "object") {
    text = raw.text || raw.hyperlink || "";
  }
  let url = String(text).trim().toLowerCase();
  if (!url) return null;
  url = url.replace(/^https?:\/\//, "");
  url = url.replace(/^www\./, "");
  url = url.split("/")[0].split("?")[0];
  return url || null;
}

function findColumnIndex(headerRow, columnCount, name) {
  for (let c = 1; c <= columnCount; c++) {
    if (headerRow.getCell(c).value === name) return c;
  }
  return null;
}

/**
 * Liest die Master-Akquise-Datei und baut Sets aus normalisierten
 * Telefonnummern und Website-Domains, die bereits bekannt sind.
 */
async function loadKnownContacts(masterFilePath) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(masterFilePath);

  const knownPhones = new Set();
  const knownWebsites = new Set();
  let scannedRows = 0;

  for (const sheetName of RELEVANT_SHEETS) {
    const sheet = workbook.getWorksheet(sheetName);
    if (!sheet) continue;

    const header = sheet.getRow(1);
    const telCol = findColumnIndex(header, sheet.columnCount, "Telefon");
    const webCol = findColumnIndex(header, sheet.columnCount, "Website");

    sheet.eachRow({ includeEmpty: false }, (row, rowIndex) => {
      if (rowIndex === 1) return;

      if (telCol) {
        const p = normalizePhone(row.getCell(telCol).value);
        if (p) knownPhones.add(p);
      }
      if (webCol) {
        const w = normalizeWebsite(row.getCell(webCol).value);
        if (w) knownWebsites.add(w);
      }
      scannedRows++;
    });
  }

  return { knownPhones, knownWebsites, scannedRows };
}

/**
 * Prüft eine Telefonnummer/Website-Kombination gegen die bekannten Kontakte.
 * Gibt { isDuplicate, matchedBy } zurück.
 */
function checkDuplicate(telefon, website, known) {
  const p = normalizePhone(telefon);
  const w = normalizeWebsite(website);

  if (p && known.knownPhones.has(p)) {
    return { isDuplicate: true, matchedBy: "Telefon" };
  }
  if (w && known.knownWebsites.has(w)) {
    return { isDuplicate: true, matchedBy: "Website" };
  }
  return { isDuplicate: false, matchedBy: null };
}

module.exports = {
  normalizePhone,
  normalizeWebsite,
  loadKnownContacts,
  checkDuplicate,
};
