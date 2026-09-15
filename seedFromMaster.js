// seedFromMaster.js
// Einmaliger Import: liest die bestehende Akquise-Master-Datei (Sheets
// Akquise/Quali-Calls/Sales-Calls/Kunden) und trägt alle bekannten
// Telefonnummern/Websites (normalisiert) in den lokalen Seen-Store ein.
//
// Danach erkennt jeder normale Lauf (npm start) automatisch, welche Firmen
// schon in der Master-Datei stehen, und lässt sie weg - ohne manuellen
// Excel-Abgleich. Kann gefahrlos erneut ausgeführt werden (nur additiv),
// z.B. wenn die Master-Datei aktualisiert wurde.
//
// Nutzung: npm run seed-from-master
//   oder:  node seedFromMaster.js "Andere_Datei.xlsx"

const config = require("./config");
const { loadKnownContacts } = require("./src/matchAkquise");
const {
  loadStore,
  saveStore,
  mergeKnownContacts,
  STORE_FILE,
} = require("./src/seenStore");

const masterFile = process.argv[2] || config.masterAkquiseFile;

async function main() {
  console.log(`\nLese Master-Datei: ${masterFile}`);
  const known = await loadKnownContacts(masterFile);
  console.log(
    `  → ${known.scannedRows} Zeilen gescannt, ${known.knownPhones.size} Telefonnummern, ${known.knownWebsites.size} Websites gefunden.`
  );

  const store = loadStore();
  const vorherPhones = store.phones.size;
  const vorherWebsites = store.websites.size;

  mergeKnownContacts(store, known);
  saveStore(store);

  console.log(
    `\n✅ Seen-Store aktualisiert: +${store.phones.size - vorherPhones} Telefonnummern, ` +
      `+${store.websites.size - vorherWebsites} Websites neu übernommen.`
  );
  console.log(`   Datei: ${STORE_FILE}\n`);
}

main().catch((err) => {
  console.error("\n❌ Fehler:", err);
  process.exit(1);
});
