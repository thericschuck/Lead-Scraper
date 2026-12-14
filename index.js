// index.js
// CLI-Einstieg. Die eigentliche Pipeline steckt in src/runScrape.js (wird
// auch von server.js für die Web-UI genutzt).
require("dotenv").config();
const config = require("./config");
const { runWizard } = require("./src/prompt");
const { runScrape } = require("./src/runScrape");

async function main() {
  const isDryRun = process.argv.includes("--dry-run");
  const isInteractive = process.argv.includes("--interactive");
  const isForce = process.argv.includes("--force");
  const includeClosed = process.argv.includes("--include-closed");
  const audit = process.argv.includes("--audit");

  const settings = isInteractive
    ? await runWizard(config)
    : {
        branchen: config.branchen,
        staedte: config.staedte,
        radiusKm: config.defaultRadiusKm,
      };

  await runScrape(
    {
      ...settings,
      dryRun: isDryRun,
      force: isForce,
      excludeClosedBusinesses: !includeClosed,
      auditNewLeads: audit,
    },
    { log: (msg) => console.log(msg) }
  );
}

main().catch((err) => {
  console.error("\n❌ Unerwarteter Fehler:", err.message);
  process.exit(1);
});
