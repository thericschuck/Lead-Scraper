// src/placesClient.js
const fetch = require("node-fetch");

/**
 * Führt eine Text-Search-Anfrage gegen die Google Places API (New) aus.
 * Dokumentation: https://developers.google.com/maps/documentation/places/web-service/text-search
 *
 * @param {string} query - z.B. "Elektriker in Aschaffenburg"
 * @param {string} apiKey
 * @param {number} maxResults
 * @param {{lat: number, lng: number, radiusMeters: number}|null} circle -
 *   optional: bevorzugt Treffer in einem Umkreis um einen Punkt (locationBias).
 *   Wichtig: Text Search unterstützt nur "locationBias" mit circle, nicht
 *   "locationRestriction" (das gibt's bei Text Search nur als Rechteck und nur
 *   für kategoriale Suchen) - d.h. das ist eine PRÄFERENZ, kein hartes
 *   Ausschlusskriterium. Treffer knapp außerhalb des Radius können noch
 *   auftauchen, wenn sie textlich stark passen.
 * @returns {Promise<Array>} rohe Places-Objekte
 */
async function searchText(query, apiKey, maxResults = 20, circle = null) {
  const body = {
    textQuery: query,
    maxResultCount: maxResults,
    languageCode: "de",
    regionCode: "DE",
    // Firmen mit businessStatus FUTURE_OPENING (bald eröffnend) sind sonst
    // per Default rausgefiltert - für Kaltakquise ein sehr heißer Lead-Typ
    // (brauchen eine Website noch VOR der Eröffnung), deshalb immer mit an.
    includeFutureOpeningBusinesses: true,
  };

  if (circle) {
    body.locationBias = {
      circle: {
        center: { latitude: circle.lat, longitude: circle.lng },
        radius: circle.radiusMeters,
      },
    };
  }

  const res = await fetch(
    "https://places.googleapis.com/v1/places:searchText",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        // FieldMask hält die Kosten niedrig: wir holen nur, was wir brauchen.
        // nationalPhoneNumber/internationalPhoneNumber/websiteUri/businessStatus
        // lösen bereits die teurere "Enterprise"-Stufe aus (siehe Preis-Kommentar
        // in runScrape.js) - googleMapsUri/primaryTypeDisplayName/openingDate
        // liegen in derselben oder einer niedrigeren Stufe und kosten dadurch
        // nichts extra (die "Enterprise + Atmosphere"-Stufe mit editorialSummary/
        // generativeSummary/reviewSummary wäre nochmal teurer, bewusst nicht drin).
        "X-Goog-FieldMask": [
          "places.id",
          "places.displayName",
          "places.formattedAddress",
          "places.nationalPhoneNumber",
          "places.internationalPhoneNumber",
          "places.websiteUri",
          "places.rating",
          "places.userRatingCount",
          "places.businessStatus",
          "places.types",
          "places.googleMapsUri",
          "places.primaryTypeDisplayName",
          "places.openingDate",
        ].join(","),
      },
      body: JSON.stringify(body),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(
      `Places API Fehler (${res.status}) für Query "${query}": ${errText}`
    );
  }

  const data = await res.json();
  return data.places || [];
}

module.exports = { searchText };
