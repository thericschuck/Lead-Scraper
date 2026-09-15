// src/prompt.js
// Interaktiver CLI-Wizard: fragt Zielgruppen/Orte/Umkreis ab, statt dass man
// jedes Mal config.js editieren muss. Nutzt Node's eingebautes "readline" -
// keine neue Abhängigkeit nötig.
//
// Wichtig: Fragen werden über den Async-Iterator der readline-Interface
// gestellt (for-await, nicht mehrere sequenzielle rl.question()-Aufrufe) -
// letzteres verliert bei bereits vollständig gepiped/gebuffertem Input
// (z.B. beim automatisierten Testen) zuverlässig alle Antworten nach der
// ersten, weil die 'line'-Events schneller feuern als die Frage danach
// gestellt wird.

const readline = require("readline/promises");

function splitList(text) {
  return text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Fragt Branchen, Orte und Umkreis interaktiv ab.
 * @param {object} config - config.js, liefert Defaults
 * @returns {Promise<{branchen: string[], staedte: string[], radiusKm: number}>}
 */
async function runWizard(config) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  console.log("\n=== Interaktiver Lead-Scraper-Wizard ===");
  console.log("(Enter ohne Eingabe = Standardwert aus config.js übernehmen)\n");

  const defaults = [
    config.branchen.join(", "),
    config.staedte.join(", "),
    String(config.defaultRadiusKm || 15),
  ];
  const labels = [
    "Zielgruppen/Branchen (kommagetrennt)",
    "Orte (kommagetrennt)",
    "Umkreis pro Ort in km",
  ];

  const answers = [];

  const promptFor = (i) =>
    process.stdout.write(`${labels[i]} [${defaults[i]}]: `);

  promptFor(0);
  for await (const line of rl) {
    const trimmed = line.trim();
    answers.push(trimmed || defaults[answers.length]);
    if (answers.length < labels.length) {
      promptFor(answers.length);
    } else {
      break;
    }
  }
  rl.close();

  return {
    branchen: splitList(answers[0]),
    staedte: splitList(answers[1]),
    radiusKm: Number(answers[2]) || config.defaultRadiusKm || 15,
  };
}

module.exports = { runWizard };
