// src/leadScore.js
// Ein einziger Prio-Score (0-100) pro Lead, damit die Liste nach "wen zuerst
// anrufen" sortierbar ist. Reine Heuristik aus den vorhandenen Signalen - die
// Gewichte stehen bewusst offen hier und lassen sich leicht nachjustieren.
//
// Eingabe ist eine Excel-/UI-Zeile (Form wie toRow() in exportExcel.js) plus
// optional ein KI-Audit (src/websiteAudit.js).

const { classifyWebsite } = require("./leadClassify");

/**
 * @returns {{score: number, gruende: string[]}}
 */
function computeScore(row, audit) {
  const typ = classifyWebsite(row.website);
  const gruende = [];
  let score;

  if (typ === "keine") {
    score = 70;
    gruende.push("keine Website (+70)");
  } else if (typ === "social") {
    score = 65;
    gruende.push("nur Social-Media statt Website (+65)");
  } else if (typ === "verzeichnis") {
    score = 60;
    gruende.push("nur Branchenbuch-/Verzeichnisprofil (+60)");
  } else if (audit && Number.isFinite(audit.relaunchBedarf)) {
    score = Math.round(audit.relaunchBedarf * 7.5);
    gruende.push(`KI: Relaunch-Bedarf ${audit.relaunchBedarf}/10 (+${score})`);
  } else {
    score = 25;
    gruende.push("Website noch nicht bewertet (+25)");
  }

  if (row.eroeffnung) {
    score += 20;
    gruende.push("eröffnet demnächst (+20)");
  }

  // Etablierter Betrieb (genug Bewertungen) = reale Firma mit Budget.
  const count = Number(row.ratingCount) || 0;
  if (count >= 5) {
    const bonus = Math.min(10, Math.round(Math.log10(count) * 5));
    score += bonus;
    gruende.push(`${count} Bewertungen (+${bonus})`);
  }

  // Ohne Telefonnummer ist es kein Cold-Call-Lead.
  if (!row.telefon) {
    score -= 30;
    gruende.push("keine Telefonnummer (-30)");
  }

  return { score: Math.max(0, Math.min(100, score)), gruende };
}

module.exports = { computeScore };
