// src/geocode.js
// Wandelt einen Ortsnamen in Lat/Lng um (Google Geocoding API), damit die
// Places-Suche einen echten Umkreis (locationRestriction circle) statt nur
// eines Textstrings nutzen kann. Ergebnisse werden lokal gecacht
// (data/geocode-cache.json), damit derselbe Ort nicht bei jedem Lauf erneut
// abgefragt und bezahlt werden muss.
//
// Hinweis: Braucht die "Geocoding API" (separat von "Places API (New)") im
// selben Google-Cloud-Projekt aktiviert, und der API Key darf nicht auf
// "Places API (New)" allein eingeschränkt sein.

const fetch = require("node-fetch");
const fs = require("fs");
const path = require("path");

const CACHE_FILE = path.join("data", "geocode-cache.json");

let cache = null;

function loadCache() {
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(CACHE_FILE, "utf8"));
  } catch {
    cache = {};
  }
  return cache;
}

function saveCache() {
  fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2));
}

/**
 * Geokodiert einen Ortsnamen zu { lat, lng }. Gecacht pro Ortsname.
 * @param {string} cityName - z.B. "Aschaffenburg"
 * @param {string} apiKey
 */
async function geocodeCity(cityName, apiKey) {
  loadCache();
  if (cache[cityName]) return cache[cityName];

  const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
    `${cityName}, Deutschland`
  )}&key=${apiKey}`;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Geocoding-Fehler (${res.status}) für "${cityName}"`);
  }

  const data = await res.json();
  if (data.status !== "OK" || !data.results?.length) {
    throw new Error(
      `Kein Geocoding-Ergebnis für "${cityName}" (Status: ${data.status})`
    );
  }

  const { lat, lng } = data.results[0].geometry.location;
  cache[cityName] = { lat, lng };
  saveCache();
  return cache[cityName];
}

module.exports = { geocodeCity };
