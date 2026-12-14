// src/leadClassify.js
// Ordnet die von der Places API gelieferte "website" ein: Viele Firmen tragen
// bei Google nur ihre Facebook-/Instagram-Seite oder ein Branchenbuch-Profil
// ein. Das ist KEINE eigene Website - für Webdesign-Akquise genauso heiß wie
// "gar keine Website".
//
// Typen: "keine" | "social" | "verzeichnis" | "eigene"

const { normalizePhone, normalizeWebsite } = require("./matchAkquise");

const SOCIAL_HOSTS = [
  "facebook.com", "fb.com", "fb.me", "instagram.com", "linktr.ee", "linktree.com",
  "tiktok.com", "xing.com", "linkedin.com", "youtube.com", "youtu.be", "x.com",
  "twitter.com", "pinterest.com", "pinterest.de", "wa.me", "whatsapp.com",
  "beacons.ai", "bio.link", "carrd.co", "lnk.bio", "threads.net",
];

const DIRECTORY_HOSTS = [
  "gelbeseiten.de", "11880.com", "dasoertliche.de", "werkenntdenbesten.de",
  "myhammer.de", "check24.de", "houzz.de", "kleinanzeigen.de", "yelp.de", "yelp.com",
  "golocal.de", "cylex.de", "meinestadt.de", "branchenbuch.de", "provenexpert.com",
  "trustpilot.com", "google.com", "g.page", "business.site", "maps.app.goo.gl",
  "wlw.de", "stadtbranchenbuch.com", "tupalo.com", "jameda.de", "immobilienscout24.de",
  "immowelt.de", "handwerker.de", "my-hammer.de", "blauarbeit.de", "bauexpertenforum.de",
  "dachdecker.com", "fachbetrieb.de", "ebay-kleinanzeigen.de", "web.de", "t-online.de",
];

function hostMatches(host, list) {
  return list.some((h) => host === h || host.endsWith("." + h));
}

function classifyWebsite(website) {
  const host = normalizeWebsite(website);
  if (!host) return "keine";
  if (hostMatches(host, SOCIAL_HOSTS)) return "social";
  if (hostMatches(host, DIRECTORY_HOSTS)) return "verzeichnis";
  return "eigene";
}

/** Domain einer eigenen Website (Schlüssel für Audit-Cache), sonst null. */
function auditDomain(website) {
  return classifyWebsite(website) === "eigene" ? normalizeWebsite(website) : null;
}

/** Stabiler Schlüssel pro Lead (für Anruf-Status), unabhängig von der Excel-Datei. */
function leadKey(row) {
  const p = normalizePhone(row.telefon);
  if (p) return "tel:" + p;
  const w = classifyWebsite(row.website) === "eigene" ? normalizeWebsite(row.website) : null;
  if (w) return "web:" + w;
  return "name:" + String(row.firma || "").toLowerCase().trim() + "|" + String(row.adresse || row.stadt || "").toLowerCase().trim();
}

/** Anzeige-Status für Excel/UI. */
function statusLabel(website) {
  const t = classifyWebsite(website);
  if (t === "keine") return "KEINE Website";
  if (t === "eigene") return "Hat Website";
  return "Nur Social/Verzeichnis";
}

module.exports = { classifyWebsite, auditDomain, leadKey, statusLabel };
