// src/leadEnrich.js
// Reichert eine Lead-Zeile (Form wie toRow()/readLeadsFromExcel) mit allem an,
// was NICHT in der Excel-Datei selbst steht: Website-Typ, Lead-Schlüssel,
// KI-Audit (Cache), Prio-Score, Anruf-Status. Wird von der Web-UI
// (/leads.json) und vom Excel-Export gleichermaßen genutzt.

const { classifyWebsite, auditDomain, leadKey, statusLabel } = require("./leadClassify");
const { computeScore } = require("./leadScore");
const { loadAudits } = require("./auditStore");
const { loadCalls } = require("./callStore");

function loadContext() {
  return { audits: loadAudits(), calls: loadCalls() };
}

function enrichRow(row, ctx) {
  const domain = auditDomain(row.website);
  const audit = domain ? ctx.audits[domain] || null : null;
  const key = leadKey(row);
  const call = ctx.calls[key] || {};
  const { score, gruende } = computeScore(row, audit);
  return {
    ...row,
    // Status immer neu aus der Website ableiten - so werden auch ältere Exporte
    // (vor der Social-/Verzeichnis-Erkennung) korrekt eingeordnet.
    status: statusLabel(row.website),
    key,
    websiteTyp: classifyWebsite(row.website),
    audit,
    prio: score,
    prioGruende: gruende,
    anrufStatus: call.status || "Neu",
    notiz: call.notiz || "",
  };
}

function enrichRows(rows, ctx = loadContext()) {
  return rows.map((r) => enrichRow(r, ctx));
}

module.exports = { loadContext, enrichRow, enrichRows };
