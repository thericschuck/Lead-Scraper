// src/dedupe.js

/**
 * Dedupliziert Places-Ergebnisse über ihre eindeutige place_id.
 * Behält bei Duplikaten den Eintrag mit den meisten Google-Bewertungen
 * (meist der "kanonische" Treffer, wenn eine Firma über mehrere Branchen-
 * Suchbegriffe auftaucht).
 *
 * @param {Array<{place: object, branche: string, stadt: string}>} entries
 * @returns {Array}
 */
function dedupeByPlaceId(entries) {
  const map = new Map();

  for (const entry of entries) {
    const id = entry.place.id;
    if (!id) continue;

    const existing = map.get(id);
    if (!existing) {
      map.set(id, entry);
      continue;
    }

    // Bei Duplikat: den mit mehr Reviews behalten, aber Branchen zusammenführen
    const existingCount = existing.place.userRatingCount || 0;
    const newCount = entry.place.userRatingCount || 0;

    const mergedBranchen = new Set([
      ...(existing.branchen || [existing.branche]),
      entry.branche,
    ]);

    const winner = newCount > existingCount ? entry : existing;
    winner.branchen = Array.from(mergedBranchen);
    map.set(id, winner);
  }

  return Array.from(map.values());
}

module.exports = { dedupeByPlaceId };
