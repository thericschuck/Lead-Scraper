// server.js
// Minimale lokale Weboberfläche für den Lead-Scraper: ein Formular
// (Branchen/Orte/Umkreis), ein Start-Knopf, Live-Log im Browser, Ergebnis-
// Tabelle direkt im Browser + Download-Link für das Ergebnis. Bewusst nur
// mit Node's eingebautem "http"-Modul gebaut - kein Express, keine neue
// Abhängigkeit (siehe CLAUDE.md: "keine neue Library ohne vorher zu fragen").
//
// Design: an schuck-webdesign.de angelehnt (Farben/Fonts aus dem Schuck-
// Redesign-Projekt übernommen), Logo/Icon liegen in public/brand/.
//
// Start: npm run web  ->  http://localhost:3000

require("dotenv").config();
const http = require("http");
const url = require("url");
const path = require("path");
const fs = require("fs");
const config = require("./config");
const { runScrape } = require("./src/runScrape");
const { readLeadsFromExcel } = require("./src/exportExcel");
const { checkWebsites } = require("./src/websiteCheck");

const PORT = process.env.PORT || 3000;

let isRunning = false;

const BRAND_DIR = path.join(__dirname, "public", "brand");
const DATA_DIR = path.join(__dirname, "public", "data");

// Jeder Lauf schreibt seine eigene, zeitgestempelte Datei (siehe
// src/runScrape.js, timestampedOutputPath) statt config.outputFile fix zu
// überschreiben - /leads.json und /download zeigen deshalb immer die
// zuletzt geschriebene Datei im output-Ordner, nicht einen festen Pfad.
function getLatestOutputFile() {
  const ext = path.extname(config.outputFile) || ".xlsx";
  const base = path.basename(config.outputFile, ext);
  // Nur Dateien, die wie ein Export dieses Tools aussehen (alter fixer Name
  // ODER "<base>_YYYY-MM-DD_HH-mm-ss.xlsx") - schließt manuell abgelegte/
  // umbenannte xlsx-Dateien im selben Ordner aus (z.B. "leads_neu_fuer_akquise.xlsx").
  const pattern = new RegExp(
    `^${base}(_\\d{4}-\\d{2}-\\d{2}_\\d{2}-\\d{2}-\\d{2})?${ext}$`
  );
  if (!fs.existsSync(config.outputDir)) return null;
  const candidates = fs
    .readdirSync(config.outputDir)
    .filter((f) => pattern.test(f))
    .map((f) => {
      const full = path.join(config.outputDir, f);
      return { full, mtime: fs.statSync(full).mtimeMs };
    })
    .sort((a, b) => b.mtime - a.mtime);
  return candidates.length ? candidates[0].full : null;
}

// ── Themes: Web-UI ist pro Route umskinnbar (siehe THEMES unten), damit
// dieselbe Anwendung als Demo im Stil eines anderen Unternehmens gezeigt
// werden kann - eine zweite Marke bedeutet nur einen neuen Theme-Eintrag
// + Route, kein Duplikat der ~900 Zeilen HTML/CSS/JS. Backend (Scrape-
// Logik, Datenhaltung) bleibt für alle Themes identisch, nur die
// Web-UI-Hülle (Farben/Fonts/Logo/Texte/Vorauswahl) ändert sich.
function mixRgb(a, b, t) {
  return a.map((c, i) => Math.round(c + (b[i] - c) * t));
}
function rgbStr(arr) {
  return arr.join(",");
}
function deriveStarPalette(accentRgb) {
  const white = [255, 255, 255];
  const black = [0, 0, 0];
  return {
    tier0: rgbStr(accentRgb),
    tier1: rgbStr(mixRgb(accentRgb, white, 0.26)),
    tier2: rgbStr(mixRgb(accentRgb, white, 0.68)),
    connection: rgbStr(mixRgb(accentRgb, white, 0.16)),
    glowStop0: rgbStr(mixRgb(accentRgb, white, 0.42)),
    glowStop1: rgbStr(mixRgb(accentRgb, white, 0.11)),
    mouseGlow: rgbStr(mixRgb(accentRgb, black, 0.35)),
  };
}

const THEMES = {
  schuck: (() => {
    const accentRgb = [127, 119, 221];
    return {
      brandName: "Schuck Webdesign",
      logoSrc: "/brand/logo.png",
      logoAlt: "Schuck Webdesign",
      logoHeight: "72px",
      faviconSrc: "/brand/icon.png",
      fontsHref:
        "https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Fraunces:ital,wght@0,400;0,600;0,900;1,400&display=swap",
      fontSans: "'DM Sans', system-ui, -apple-system, sans-serif",
      fontDisplay: "'Fraunces', serif",
      displayWeight: "600",
      displayStyle: "italic",
      eyebrow: "Internes Tool",
      heading: "Lead-Scraper",
      sub: "Zielgruppen, Orte und Umkreis eintragen — Ergebnis erscheint direkt hier und als Excel-Download.",
      footer: "Schuck Webdesign — Lead-Scraper (lokal, keine Daten verlassen diesen Rechner außer via Google Places API)",
      defaultRadiusKm: config.defaultRadiusKm,
      defaultBranchen: config.branchen,
      defaultStaedte: config.staedte,
      mode: "dark",
      showStars: true,
      logoBadgeBg: null,
      cardShadow: "0 4px 24px rgba(0,0,0,0.25), inset 0 1px 0 rgba(255,255,255,0.06)",
      cardBackdropFilter: "blur(2px) saturate(150%)",
      colors: {
        bg: "#080808",
        panel: "rgba(255,255,255,0.03)",
        panelBorder: "rgba(255,255,255,0.08)",
        panelSolid: "rgba(10,10,14,0.95)",
        text: "#F5F5F0",
        textMuted: "rgba(245,245,240,0.72)",
        textFaint: "rgba(245,245,240,0.46)",
        accent: "#7F77DD",
        accentRgb: rgbStr(accentRgb),
        accentSoft: "rgba(127,119,221,0.18)",
        accentText: rgbStr(mixRgb(accentRgb, [255, 255, 255], 0.6)),
        trackOff: "rgba(255,255,255,0.1)",
        hoverOverlay: "rgba(255,255,255,0.18)",
        inputBg: "rgba(0,0,0,0.18)",
        statBg: "rgba(0,0,0,0.14)",
        tableBg: "rgba(0,0,0,0.10)",
        theadBg: "rgba(0,0,0,0.22)",
        buttonHoverBg: "#fff",
        statusGutBg: "rgba(74,222,128,0.15)", statusGutText: "#4ade80",
        statusUnklarBg: "rgba(250,204,21,0.15)", statusUnklarText: "#facc15",
        statusSchlechtBg: "rgba(248,113,113,0.15)", statusSchlechtText: "#f87171",
        stars: deriveStarPalette(accentRgb),
      },
    };
  })(),

  mysales: (() => {
    // Helle Variante, 1:1 aus den echten CSS-Custom-Properties von mysales-
    // consulting.de übernommen: --color-paper (heller Seitenhintergrund)
    // + --color-cherry (Rot-Akzent) statt der dunklen Hero-Palette (--color-
    // abyss/--color-beige) aus der ersten Version - deren Website nutzt
    // beide Stimmungen, hell+rot ist näher an ihrem Formular-/Content-Look.
    // Fonts (Archivo + Instrument Serif) und Logo weiterhin von dort. Ihr
    // Logo ist reinweiß (nur für den dunklen Hero gedacht, keine separate
    // Dark-on-Light-Variante auf der Seite vorhanden) - deshalb auf einem
    // kleinen dunklen Badge-Chip statt direkt auf hellem Grund platziert.
    const accentRgb = [196, 22, 28]; // --color-cherry #c4161c
    const textRgb = [31, 13, 17]; // --color-wine #1f0d11
    return {
      brandName: "MySales Consulting",
      logoSrc: "/brand/mysales-logo.webp",
      logoAlt: "MySales Consulting",
      logoHeight: "40px",
      logoBadgeBg: "#150809", // --color-wine-deep
      faviconSrc: "/brand/mysales-icon.png",
      fontsHref:
        "https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700&family=Instrument+Serif:ital@0;1&display=swap",
      fontSans: "'Archivo', system-ui, -apple-system, sans-serif",
      fontDisplay: "'Instrument Serif', serif",
      displayWeight: "400",
      displayStyle: "italic",
      eyebrow: "Demo für MySales Consulting",
      heading: "Lead-Scraper",
      sub: "Frisch qualifizierte Agenturen, Berater und Einzelunternehmer finden — als Basis für eure 1:1-Akquise. Ergebnis erscheint direkt hier und als Excel-Download.",
      footer: "MySales Consulting × Schuck Webdesign — Lead-Scraper Demo (lokal, keine Daten verlassen diesen Rechner außer via Google Places API)",
      defaultRadiusKm: 25,
      defaultBranchen: [
        "Marketingagentur",
        "Social-Media-Agentur",
        "Werbeagentur",
        "Webdesign",
        "Digital Solutions",
      ],
      defaultStaedte: [
        "Hamburg", "Berlin", "München", "Köln", "Frankfurt am Main",
        "Stuttgart", "Düsseldorf", "Leipzig", "Dortmund", "Bremen",
        "Dresden", "Hannover", "Nürnberg",
      ],
      mode: "light",
      showStars: false,
      cardShadow: "0 1px 2px rgba(31,13,17,0.05), 0 16px 40px rgba(31,13,17,0.08)",
      cardBackdropFilter: "none",
      colors: {
        bg: "#f8f3ee", // --color-paper
        panel: "#ffffff",
        panelBorder: "rgba(31,13,17,0.08)",
        panelSolid: "rgba(255,255,255,0.98)",
        text: "#1f0d11", // --color-wine
        textMuted: "rgba(31,13,17,0.66)",
        textFaint: "rgba(31,13,17,0.42)",
        accent: "#c4161c", // --color-cherry
        accentRgb: rgbStr(accentRgb),
        accentSoft: "rgba(196,22,28,0.10)",
        accentText: rgbStr(mixRgb(accentRgb, textRgb, 0.3)), // --color-bordeaux-nah: dunkleres Rot für Lesbarkeit auf hellem Badge
        trackOff: "rgba(31,13,17,0.15)",
        hoverOverlay: "rgba(31,13,17,0.08)",
        inputBg: "rgba(31,13,17,0.045)",
        statBg: "rgba(31,13,17,0.03)",
        tableBg: "rgba(31,13,17,0.02)",
        theadBg: "rgba(31,13,17,0.05)",
        buttonHoverBg: "#000000",
        // Grün/Gelb/Rot für den Website-Check brauchen auf hellem Grund
        // dunklere, kräftigere Töne als auf dunklem - sonst zu wenig Kontrast.
        statusGutBg: "rgba(22,163,74,0.12)", statusGutText: "#15803d",
        statusUnklarBg: "rgba(217,119,6,0.14)", statusUnklarText: "#b45309",
        statusSchlechtBg: "rgba(220,38,38,0.12)", statusSchlechtText: "#b91c1c",
        stars: deriveStarPalette(accentRgb),
      },
    };
  })(),
};

function splitList(text) {
  return String(text || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function renderForm(theme) {
  const c = theme.colors;
  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Lead-Scraper · ${theme.brandName}</title>
<link rel="icon" href="${theme.faviconSrc}" type="image/png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="${theme.fontsHref}" rel="stylesheet">
<style>
  :root {
    color-scheme: ${theme.mode};
    --bg: ${c.bg};
    --panel: ${c.panel};
    --panel-border: ${c.panelBorder};
    --panel-solid: ${c.panelSolid};
    --text: ${c.text};
    --text-muted: ${c.textMuted};
    --text-faint: ${c.textFaint};
    --accent: ${c.accent};
    --accent-rgb: ${c.accentRgb};
    --accent-soft: ${c.accentSoft};
    --accent-text: rgb(${c.accentText});
    --track-off: ${c.trackOff};
    --hover-overlay: ${c.hoverOverlay};
    --input-bg: ${c.inputBg};
    --stat-bg: ${c.statBg};
    --table-bg: ${c.tableBg};
    --thead-bg: ${c.theadBg};
    --button-hover-bg: ${c.buttonHoverBg};
    --status-gut-bg: ${c.statusGutBg}; --status-gut-text: ${c.statusGutText};
    --status-unklar-bg: ${c.statusUnklarBg}; --status-unklar-text: ${c.statusUnklarText};
    --status-schlecht-bg: ${c.statusSchlechtBg}; --status-schlecht-text: ${c.statusSchlechtText};
    --font-sans: ${theme.fontSans};
    --font-display: ${theme.fontDisplay};
    --display-weight: ${theme.displayWeight};
    --display-style: ${theme.displayStyle};
    --card-shadow: ${theme.cardShadow};
    --card-backdrop: ${theme.cardBackdropFilter};
    --radius: 14px;
  }
  * { box-sizing: border-box; }
  html, body { background: var(--bg); }
  body {
    font-family: var(--font-sans);
    max-width: 900px;
    margin: 0 auto;
    padding: 56px 20px 80px;
    color: var(--text);
    line-height: 1.5;
    position: relative;
  }

  /* ── Sternenhintergrund + Glow, 1:1 aus components/public/ParticleCanvas.tsx
     und der Hero-Section (app/(public)/page.tsx) im Schuck-Redesign-Projekt
     übernommen - gleiche Gradient-Werte, gleiche Partikel-Parameter. ── */
  #stars { position: fixed; inset: 0; z-index: -3; display: block; }
  .atmo-glow {
    position: fixed; inset: 0; z-index: -2; pointer-events: none;
    background: radial-gradient(ellipse 70% 55% at 50% 48%, rgba(var(--accent-rgb),0.055) 0%, transparent 70%);
  }
  .atmo-vignette {
    position: fixed; inset: 0; z-index: -2; pointer-events: none;
    background: radial-gradient(ellipse 100% 100% at 50% 50%, transparent 35%, rgba(0,0,0,0.55) 100%);
  }

  header.hero { text-align: center; margin-bottom: 40px; }
  header.hero img { height: ${theme.logoHeight}; width: auto; display: block; }
  header.hero > img { margin-bottom: 22px; }
  .logo-badge {
    display: inline-flex; align-items: center; justify-content: center;
    padding: 16px 30px; border-radius: 14px; margin-bottom: 22px;
  }
  .eyebrow {
    font-size: 11px; text-transform: uppercase; letter-spacing: 0.14em;
    color: var(--accent); font-weight: 600; margin: 0 0 10px;
  }
  h1 {
    font-family: var(--font-display); font-weight: var(--display-weight); font-style: var(--display-style);
    font-size: clamp(1.7rem, 4vw, 2.3rem); margin: 0 0 10px; letter-spacing: -0.01em;
  }
  header.hero p.sub { color: var(--text-muted); margin: 0; font-size: 0.95rem; }

  .card {
    background: var(--panel);
    border: 1px solid var(--panel-border);
    border-radius: 16px;
    padding: 28px;
    margin-bottom: 24px;
    backdrop-filter: var(--card-backdrop);
    -webkit-backdrop-filter: var(--card-backdrop);
    box-shadow: var(--card-shadow);
    position: relative;
  }
  .card h2 {
    font-family: var(--font-display); font-weight: var(--display-weight); font-size: 1.05rem;
    margin: 0 0 18px; display: flex; align-items: center; gap: 8px;
  }

  label.field-label {
    display: block; font-size: 0.82rem; font-weight: 600; color: var(--text);
    margin-top: 20px; margin-bottom: 8px;
  }
  label.field-label:first-of-type { margin-top: 0; }
  .field-hint { font-weight: 400; color: var(--text-muted); font-size: 0.78rem; }

  textarea, input[type=number], .combo-input {
    width: 100%; padding: 11px 13px; border-radius: 10px;
    border: 1px solid var(--panel-border); background: var(--input-bg);
    color: var(--text); font-family: inherit; font-size: 0.92rem;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  textarea { min-height: 76px; resize: vertical; }
  textarea:focus, input:focus {
    outline: none; border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--accent-soft);
  }

  /* ── Durchsuchbares Multi-Select (Branchen/Orte) ────────────────── */
  .combo { position: relative; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
  .chips:empty { display: none; }
  .chip {
    display: inline-flex; align-items: center; gap: 5px; padding: 5px 6px 5px 12px;
    background: var(--accent-soft); border: 1px solid rgba(var(--accent-rgb),0.4);
    color: var(--text); border-radius: 999px; font-size: 0.82rem; line-height: 1.3;
  }
  .chip button {
    all: unset; cursor: pointer; width: 16px; height: 16px; display: flex;
    align-items: center; justify-content: center; border-radius: 50%;
    color: var(--text-muted); font-size: 0.85rem;
  }
  .chip button:hover { background: var(--hover-overlay); color: var(--text); }
  .chip.armed { background: var(--accent); border-color: var(--accent); }
  .chip.armed, .chip.armed button { color: var(--bg); }

  .combo-panel {
    display: none; position: absolute; left: 0; right: 0; top: calc(100% + 6px); z-index: 30;
    max-height: 300px; overflow-y: auto; background: var(--panel-solid);
    border: 1px solid var(--panel-border); border-radius: 10px;
    backdrop-filter: blur(16px); box-shadow: 0 16px 36px rgba(0,0,0,0.45);
  }
  .combo-panel.open { display: block; }
  .combo-panel .group-label {
    padding: 8px 14px 4px; font-size: 0.66rem; text-transform: uppercase; letter-spacing: 0.06em;
    color: var(--accent); font-weight: 700; position: sticky; top: 0; background: var(--panel-solid);
  }
  .combo-panel .option {
    padding: 9px 14px; font-size: 0.85rem; cursor: pointer; color: var(--text);
  }
  .combo-panel .option .sub { color: var(--text-faint); font-size: 0.74rem; margin-left: 6px; }
  .combo-panel .option.active, .combo-panel .option:hover { background: var(--accent-soft); }
  .combo-panel .option-add { color: var(--accent); font-weight: 600; }
  .combo-panel .empty { padding: 12px 14px; color: var(--text-faint); font-size: 0.82rem; }

  .toggle-row {
    display: flex; align-items: center; justify-content: space-between;
    gap: 16px; padding: 14px 0; border-top: 1px solid var(--panel-border);
  }
  .toggle-row:first-of-type { border-top: none; margin-top: 22px; }
  .toggle-row .toggle-text strong { display: block; font-size: 0.88rem; font-weight: 600; }
  .toggle-row .toggle-text span { font-size: 0.78rem; color: var(--text-muted); }

  .switch { position: relative; width: 42px; height: 24px; flex-shrink: 0; }
  .switch input { opacity: 0; width: 0; height: 0; position: absolute; }
  .switch .track {
    position: absolute; inset: 0; background: var(--track-off);
    border-radius: 999px; transition: background 0.2s ease; cursor: pointer;
  }
  .switch .track::after {
    content: ''; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px;
    background: #fff; border-radius: 50%; transition: transform 0.2s ease;
    box-shadow: 0 1px 3px rgba(0,0,0,0.25);
  }
  .switch input:checked + .track { background: var(--accent); }
  .switch input:checked + .track::after { transform: translateX(18px); }

  button.primary {
    margin-top: 26px; width: 100%; padding: 14px 24px; border: none; border-radius: 10px;
    background: var(--text); color: var(--bg); font-weight: 700; cursor: pointer;
    font-size: 0.95rem; font-family: inherit; transition: background 0.15s ease, transform 0.1s ease;
  }
  button.primary:hover:not(:disabled) { background: var(--button-hover-bg); }
  button.primary:active:not(:disabled) { transform: scale(0.99); }
  button.primary:disabled { background: #333; color: #888; cursor: not-allowed; }

  #logCard { display: none; }
  .log-titlebar {
    display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px;
  }
  .log-titlebar h2 { margin: 0; }
  .status-pill {
    display: inline-flex; align-items: center; gap: 6px; font-size: 0.75rem;
    color: var(--text-muted); font-weight: 600;
  }
  .status-pill .dot {
    width: 7px; height: 7px; border-radius: 50%; background: var(--accent);
    animation: pulse 1.4s ease-in-out infinite;
  }
  @keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.3; } }

  #log {
    white-space: pre-wrap; background: #000; color: var(--accent); padding: 16px;
    border-radius: 10px; max-height: 420px; overflow-y: auto;
    font-family: "SFMono-Regular", Consolas, monospace; font-size: 0.8rem;
    border: 1px solid var(--panel-border);
  }

  #resultsCard { display: none; }
  .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 22px; }
  @media (max-width: 620px) { .stats { grid-template-columns: 1fr; } }
  .stat {
    background: var(--stat-bg); border: 1px solid var(--panel-border);
    border-radius: 10px; padding: 16px;
  }
  .stat .n { font-family: var(--font-display); font-size: 1.7rem; font-weight: var(--display-weight); }
  .stat .l { font-size: 0.76rem; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.06em; margin-top: 2px; }

  .results-toolbar { display: flex; gap: 12px; align-items: center; margin-bottom: 16px; flex-wrap: wrap; }
  #filterInput { flex: 1; min-width: 180px; }
  a.btn-outline {
    display: inline-flex; align-items: center; gap: 6px; padding: 10px 18px;
    border-radius: 10px; border: 1px solid var(--panel-border); color: var(--text);
    text-decoration: none; font-size: 0.85rem; font-weight: 600; white-space: nowrap;
    transition: border-color 0.15s ease, color 0.15s ease;
  }
  a.btn-outline:hover { border-color: var(--accent); color: var(--accent); }

  .table-wrap { overflow-x: auto; border: 1px solid var(--panel-border); border-radius: 10px; background: var(--table-bg); }
  table { width: 100%; border-collapse: collapse; font-size: 0.84rem; }
  thead th {
    text-align: left; padding: 11px 14px; background: var(--thead-bg);
    color: var(--text-muted); font-size: 0.72rem; text-transform: uppercase;
    letter-spacing: 0.05em; font-weight: 600; position: sticky; top: 0;
    border-bottom: 1px solid var(--panel-border);
  }
  thead th.sortable { cursor: pointer; user-select: none; white-space: nowrap; }
  thead th.sortable:hover { color: var(--accent); }
  thead th.sortable .sort-arrow { font-size: 0.9em; opacity: 0.7; }
  tbody td { padding: 11px 14px; border-bottom: 1px solid rgba(255,255,255,0.07); vertical-align: top; color: var(--text); }
  tbody tr:last-child td { border-bottom: none; }
  tbody tr:hover { background: rgba(255,255,255,0.04); }
  tbody tr.prio td:first-child { box-shadow: inset 3px 0 0 var(--accent); }
  td.website a { color: var(--text-muted); text-decoration: none; }
  td.website a:hover { color: var(--accent); }
  .badge {
    display: inline-block; padding: 3px 9px; border-radius: 999px; font-size: 0.7rem; font-weight: 600;
  }
  .badge.no-site { background: var(--accent-soft); color: var(--accent-text); }
  .badge.has-site { background: rgba(255,255,255,0.09); color: var(--text-muted); }
  .badge.future-opening { background: var(--accent-soft); color: var(--accent-text); }
  td.maps a { color: var(--text-muted); text-decoration: none; }
  td.maps a:hover { color: var(--accent); }
  .badge.check-pending { background: rgba(255,255,255,0.06); color: var(--text-faint); }
  .badge.check-checking { background: rgba(255,255,255,0.06); color: var(--text-muted); }
  .badge.check-gut { background: var(--status-gut-bg); color: var(--status-gut-text); }
  .badge.check-unklar { background: var(--status-unklar-bg); color: var(--status-unklar-text); }
  .badge.check-schlecht, .badge.check-nicht-erreichbar { background: var(--status-schlecht-bg); color: var(--status-schlecht-text); }
  .empty-note { color: var(--text-muted); font-size: 0.88rem; padding: 8px 2px 0; }

  .table-actions { display: flex; align-items: center; gap: 14px; margin-top: 14px; flex-wrap: wrap; }
  .table-actions button.btn-outline { background: none; font-family: inherit; cursor: pointer; }
  .table-actions button.btn-outline:disabled { opacity: 0.45; cursor: not-allowed; }
  .check-status { font-size: 0.78rem; color: var(--text-muted); }

  .pagination { display: none; align-items: center; justify-content: center; gap: 16px; margin-top: 16px; }
  .pagination #pageInfo { font-size: 0.8rem; color: var(--text-muted); }
  .pagination button.btn-outline { background: none; font-family: inherit; cursor: pointer; }
  .pagination button.btn-outline:disabled { opacity: 0.35; cursor: not-allowed; }
  .pagination button.btn-outline:disabled:hover { border-color: var(--panel-border); color: var(--text); }

  footer.page-footer {
    text-align: center; margin-top: 48px; color: var(--text-faint); font-size: 0.78rem;
  }
</style>
</head>
<body>

${theme.showStars ? `<canvas id="stars" aria-hidden="true"></canvas>
<div class="atmo-glow" aria-hidden="true"></div>
<div class="atmo-vignette" aria-hidden="true"></div>` : ""}

<header class="hero">
  ${theme.logoBadgeBg
    ? `<div class="logo-badge" style="background:${theme.logoBadgeBg}"><img src="${theme.logoSrc}" alt="${theme.logoAlt}"></div>`
    : `<img src="${theme.logoSrc}" alt="${theme.logoAlt}">`}
  <p class="eyebrow">${theme.eyebrow}</p>
  <h1>${theme.heading}</h1>
  <p class="sub">${theme.sub}</p>
</header>

<form id="scrapeForm">
  <div class="card">
    <h2>Suchparameter</h2>

    <label class="field-label">Zielgruppen / Branchen <span class="field-hint">(suchen &amp; auswählen, eigene Begriffe gehen auch)</span></label>
    <div class="combo">
      <div class="chips" id="branchenChips"></div>
      <input type="text" class="combo-input" id="branchenInput" placeholder="Branche suchen …" autocomplete="off">
      <div class="combo-panel" id="branchenPanel"></div>
    </div>
    <input type="hidden" name="branchen" id="branchenHidden">

    <label class="field-label">Orte <span class="field-hint">(alle deutschen Gemeinden durchsuchbar, eigene Begriffe gehen auch)</span></label>
    <div class="combo">
      <div class="chips" id="staedteChips"></div>
      <input type="text" class="combo-input" id="staedteInput" placeholder="Ort suchen …" autocomplete="off">
      <div class="combo-panel" id="staedtePanel"></div>
    </div>
    <input type="hidden" name="staedte" id="staedteHidden">

    <label class="field-label">Umkreis pro Ort <span class="field-hint">(km)</span></label>
    <input type="number" name="radiusKm" value="${theme.defaultRadiusKm}" min="1" max="50">

    <div class="toggle-row">
      <div class="toggle-text">
        <strong>Dry-Run</strong>
        <span>Nur Vorschau, keine echten API-Calls / Kosten</span>
      </div>
      <label class="switch">
        <input type="checkbox" id="dryRun" name="dryRun">
        <span class="track"></span>
      </label>
    </div>

    <div class="toggle-row">
      <div class="toggle-text">
        <strong>Cooldown ignorieren</strong>
        <span>Erzwingt erneute Suche, auch wenn kürzlich schon gesucht — kostet mehr</span>
      </div>
      <label class="switch">
        <input type="checkbox" id="force" name="force">
        <span class="track"></span>
      </label>
    </div>

    <div class="toggle-row">
      <div class="toggle-text">
        <strong>Geschlossene Betriebe ausschließen</strong>
        <span>Filtert dauerhaft/vorübergehend geschlossene Treffer aus dem Export</span>
      </div>
      <label class="switch">
        <input type="checkbox" id="excludeClosed" name="excludeClosed" checked>
        <span class="track"></span>
      </label>
    </div>

    <button type="submit" class="primary" id="startBtn">Lauf starten</button>
  </div>
</form>

<div class="card" id="logCard">
  <div class="log-titlebar">
    <h2>📜 Live-Log</h2>
    <span class="status-pill" id="statusPill"><span class="dot"></span> läuft …</span>
  </div>
  <pre id="log"></pre>
</div>

<div class="card" id="resultsCard">
  <h2>✅ Ergebnis</h2>
  <div class="stats">
    <div class="stat"><div class="n" id="statTotal">0</div><div class="l">Neue Leads</div></div>
    <div class="stat"><div class="n" id="statNoSite">0</div><div class="l">Ohne Website</div></div>
    <div class="stat"><div class="n" id="statSite">0</div><div class="l">Mit Website</div></div>
  </div>
  <div class="results-toolbar">
    <input type="text" id="filterInput" placeholder="Filtern nach Firma, Ort, Branche …">
    <a class="btn-outline" href="/download" id="downloadLink">⬇ Als Excel herunterladen</a>
  </div>
  <div class="table-wrap">
    <table>
      <thead>
        <tr>
          <th>Firma</th>
          <th>Branche(n)</th>
          <th>Stadt</th>
          <th>Telefon</th>
          <th>Website</th>
          <th>Karte</th>
          <th class="sortable" data-key="ratingCount" id="thRating" title="Sortieren nach Anzahl Bewertungen — wenige Bewertungen deuten oft auf mehr Bedarf hin">Rating <span class="sort-arrow"></span></th>
          <th>Status</th>
          <th title="Nur befüllt, wenn die Firma bei Google noch gar nicht offen ist, sondern erst an diesem Datum eröffnet (businessStatus FUTURE_OPENING) - kein Gründungsdatum, meistens leer">Eröffnet demnächst</th>
          <th>Website-Check</th>
        </tr>
      </thead>
      <tbody id="leadsBody"></tbody>
    </table>
  </div>
  <div class="table-actions">
    <button type="button" class="btn-outline" id="checkWebsitesBtn">🔍 Websites auf dieser Seite prüfen</button>
    <span id="checkStatus" class="check-status"></span>
  </div>
  <div class="pagination" id="pagination">
    <button type="button" class="btn-outline" id="prevPage">‹ Zurück</button>
    <span id="pageInfo"></span>
    <button type="button" class="btn-outline" id="nextPage">Weiter ›</button>
  </div>
  <p class="empty-note" id="emptyNote" style="display:none;">Keine neuen Leads in diesem Lauf — entweder schon bekannt oder keine Treffer.</p>
</div>

<footer class="page-footer">${theme.footer}</footer>

<script>
// ── Sternenhintergrund ──────────────────────────────────────────────────
// Vereinfachter Port von components/public/ParticleCanvas.tsx aus dem
// Schuck-Redesign-Projekt (dieselbe Optik wie auf der Kontaktseite),
// bewusst ohne React/Canvas-Library - reines Canvas2D, fest auf den
// Viewport positioniert (unabhängig von der Höhe der Leads-Tabelle).
(function initStars() {
  const canvas = document.getElementById('stars');
  if (!canvas) return; // Theme ohne Sternenhintergrund (z.B. helle Variante)
  const ctx = canvas.getContext('2d');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const STARS = ${JSON.stringify(c.stars)}; // Palette aus dem aktuellen Theme abgeleitet (siehe deriveStarPalette)

  const DENSITY = 2800; // niedriger = mehr Sterne (Original-Hero-Wert war 7000)
  const CONNECTION_DIST = 90;
  const REPEL_RADIUS = 180;

  let W = 0, H = 0, particles = [], frame = 0, animId;
  const mouse = { x: -9999, y: -9999 };

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    init();
  }

  function init() {
    const count = Math.floor((W * H) / DENSITY);
    particles = Array.from({ length: count }, () => {
      const rand = Math.random();
      const tier = rand < 0.68 ? 0 : rand < 0.95 ? 1 : 2;
      const r = tier === 0 ? Math.random() * 0.8 + 0.25 : tier === 1 ? Math.random() * 1.0 + 1.1 : Math.random() * 1.4 + 2.2;
      const baseAlpha = tier === 0 ? Math.random() * 0.20 + 0.18 : tier === 1 ? Math.random() * 0.25 + 0.40 : Math.random() * 0.15 + 0.75;
      return {
        x: Math.random() * W, y: Math.random() * H,
        vx: (Math.random() - 0.5) * 0.10, vy: (Math.random() - 0.5) * 0.10,
        r, tier, phase: Math.random() * Math.PI * 2,
        phaseSpeed: tier === 2 ? Math.random() * 0.018 + 0.010 : tier === 1 ? Math.random() * 0.010 + 0.004 : Math.random() * 0.004 + 0.001,
        baseAlpha,
      };
    });
  }

  function drawGlow(x, y, r, alpha) {
    const grd = ctx.createRadialGradient(x, y, 0, x, y, r * 5);
    grd.addColorStop(0, 'rgba(' + STARS.glowStop0 + ',' + (alpha * 0.5) + ')');
    grd.addColorStop(0.35, 'rgba(' + STARS.glowStop1 + ',' + (alpha * 0.18) + ')');
    grd.addColorStop(1, 'rgba(' + STARS.tier0 + ',0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(x, y, r * 5, 0, Math.PI * 2);
    ctx.fill();
  }

  function tick() {
    ctx.clearRect(0, 0, W, H);
    frame++;

    if (mouse.x > 0) {
      const grd = ctx.createRadialGradient(mouse.x, mouse.y, 0, mouse.x, mouse.y, 170);
      grd.addColorStop(0, 'rgba(' + STARS.mouseGlow + ',0.06)');
      grd.addColorStop(1, 'rgba(' + STARS.mouseGlow + ',0)');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, W, H);
    }

    for (const p of particles) {
      if (p.tier === 2) {
        const twinkle = Math.sin(frame * p.phaseSpeed + p.phase);
        drawGlow(p.x, p.y, p.r, p.baseAlpha + twinkle * 0.18);
      }
    }

    for (const p of particles) {
      const dx = mouse.x - p.x, dy = mouse.y - p.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < REPEL_RADIUS && dist > 0) {
        const force = (1 - dist / REPEL_RADIUS) * 0.22;
        p.x -= (dx / dist) * force;
        p.y -= (dy / dist) * force;
      }
      p.vx *= 0.999; p.vy *= 0.999;
      p.x += p.vx; p.y += p.vy;
      if (p.x < 0) p.x = W; else if (p.x > W) p.x = 0;
      if (p.y < 0) p.y = H; else if (p.y > H) p.y = 0;

      const twinkle = Math.sin(frame * p.phaseSpeed + p.phase);
      const alpha = Math.max(0.05, p.baseAlpha + twinkle * (p.tier === 2 ? 0.20 : p.tier === 1 ? 0.10 : 0.05));
      const color = p.tier === 2 ? 'rgba(' + STARS.tier2 + ',' + alpha + ')' : p.tier === 1 ? 'rgba(' + STARS.tier1 + ',' + alpha + ')' : 'rgba(' + STARS.tier0 + ',' + alpha + ')';

      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();

      if (p.tier === 2) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 0.4, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,' + (alpha * 0.6) + ')';
        ctx.fill();
      }
    }

    ctx.lineWidth = 0.55;
    for (let i = 0; i < particles.length; i++) {
      for (let j = i + 1; j < particles.length; j++) {
        const dx = particles[i].x - particles[j].x, dy = particles[i].y - particles[j].y;
        const distSq = dx * dx + dy * dy;
        if (distSq < CONNECTION_DIST * CONNECTION_DIST) {
          const alpha = (1 - Math.sqrt(distSq) / CONNECTION_DIST) * 0.22;
          ctx.strokeStyle = 'rgba(' + STARS.connection + ',' + alpha + ')';
          ctx.beginPath();
          ctx.moveTo(particles[i].x, particles[i].y);
          ctx.lineTo(particles[j].x, particles[j].y);
          ctx.stroke();
        }
      }
    }

    if (!reduceMotion) animId = requestAnimationFrame(tick);
  }

  window.addEventListener('resize', resize);
  if (!reduceMotion) {
    window.addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
    window.addEventListener('mouseleave', () => { mouse.x = -9999; mouse.y = -9999; });
  }

  resize();
  tick(); // zeichnet mind. ein Bild; bei reduceMotion bleibt es dabei (kein weiteres rAF)
})();

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

// ── Durchsuchbares Multi-Select für Branchen/Orte ───────────────────────
// Lädt die vollständigen Kataloge (Google Places "Table A"-Typen bzw. alle
// deutschen Gemeinden laut Destatis-Gemeindeverzeichnis) einmalig nach und
// filtert danach rein client-seitig - kein Request pro Tastendruck. Eigene,
// nicht gelistete Begriffe bleiben über "+ … hinzufügen" möglich. Ergebnis
// landet als kommagetrennter String im gleichnamigen Hidden-Input, genau
// wie vorher bei den Textareas - Formular-Submit-Code bleibt unverändert.
const INITIAL_BRANCHEN = ${JSON.stringify(theme.defaultBranchen)};
const INITIAL_STAEDTE = ${JSON.stringify(theme.defaultStaedte)};

function createCombo({ inputEl, chipsEl, panelEl, hiddenEl, data, initial }) {
  const items = [...initial];
  let currentOptions = [];
  let highlighted = -1;

  const norm = (s) => String(s || '').trim().toLowerCase();
  let deleteArmed = false; // Backspace bei leerem Suchfeld: 1x markiert den letzten Chip, 2x löscht ihn - verhindert versehentliches Wegputzen bereits gewählter Einträge beim Tippen/Korrigieren

  function syncHidden() {
    hiddenEl.value = items.join(', ');
  }

  function renderChips() {
    chipsEl.innerHTML = items.map((v, i) =>
      '<span class="chip' + (deleteArmed && i === items.length - 1 ? ' armed' : '') + '">' + escapeHtml(v) + '<button type="button" data-i="' + i + '" aria-label="Entfernen">×</button></span>'
    ).join('');
    chipsEl.querySelectorAll('button').forEach((btn) => {
      btn.addEventListener('click', () => {
        deleteArmed = false;
        items.splice(Number(btn.dataset.i), 1);
        renderChips();
        syncHidden();
      });
    });
  }

  function closePanel() {
    panelEl.classList.remove('open');
    panelEl.innerHTML = '';
    highlighted = -1;
  }

  function addItem(value) {
    const v = String(value || '').trim();
    if (!v || items.some((x) => norm(x) === norm(v))) {
      inputEl.value = '';
      closePanel();
      return;
    }
    items.push(v);
    renderChips();
    syncHidden();
    inputEl.value = '';
    closePanel();
    inputEl.focus();
  }

  function openPanelWith(query) {
    const q = norm(query);
    let matches = !q ? data : data.filter((d) => norm(d.label).includes(q));
    matches = matches.filter((d) => !items.some((x) => norm(x) === norm(d.value)));
    matches = matches.slice(0, 60);

    const exact = data.some((d) => norm(d.label) === q || norm(d.value) === q);
    currentOptions = matches.slice();
    if (query.trim() && !exact) {
      currentOptions.unshift({ type: 'add', value: query.trim(), label: query.trim() });
    }

    if (!currentOptions.length) {
      panelEl.innerHTML = '<div class="empty">' + (q ? 'Keine Treffer.' : 'Tippen zum Suchen …') + '</div>';
      panelEl.classList.add('open');
      highlighted = -1;
      return;
    }

    let html = '';
    let lastGroup = null;
    currentOptions.forEach((opt, i) => {
      if (opt.type === 'add') {
        html += '<div class="option option-add" data-i="' + i + '">+ "' + escapeHtml(opt.value) + '" hinzufügen</div>';
        lastGroup = null;
        return;
      }
      if (opt.group && opt.group !== lastGroup) {
        html += '<div class="group-label">' + escapeHtml(opt.group) + '</div>';
        lastGroup = opt.group;
      }
      html += '<div class="option" data-i="' + i + '">' + escapeHtml(opt.label) +
        (opt.sub ? '<span class="sub">' + escapeHtml(opt.sub) + '</span>' : '') + '</div>';
    });
    panelEl.innerHTML = html;
    panelEl.classList.add('open');
    highlighted = -1;
    panelEl.querySelectorAll('.option').forEach((el) => {
      el.addEventListener('mousedown', (e) => {
        e.preventDefault();
        addItem(currentOptions[Number(el.dataset.i)].value);
      });
    });
  }

  function moveHighlight(delta) {
    const opts = panelEl.querySelectorAll('.option');
    if (!opts.length) return;
    highlighted = (highlighted + delta + opts.length) % opts.length;
    opts.forEach((el, i) => el.classList.toggle('active', i === highlighted));
    opts[highlighted].scrollIntoView({ block: 'nearest' });
  }

  inputEl.addEventListener('input', () => {
    if (deleteArmed) { deleteArmed = false; renderChips(); }
    openPanelWith(inputEl.value);
  });
  inputEl.addEventListener('focus', () => openPanelWith(inputEl.value));
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); moveHighlight(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveHighlight(-1); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const opts = panelEl.querySelectorAll('.option');
      if (highlighted >= 0 && opts[highlighted]) {
        addItem(currentOptions[Number(opts[highlighted].dataset.i)].value);
      } else if (inputEl.value.trim()) {
        addItem(inputEl.value);
      }
    } else if (e.key === 'Escape') {
      if (deleteArmed) { deleteArmed = false; renderChips(); }
      else closePanel();
    } else if (e.key === 'Backspace' && !inputEl.value && items.length) {
      if (deleteArmed) {
        items.pop();
        deleteArmed = false;
        renderChips();
        syncHidden();
      } else {
        deleteArmed = true;
        renderChips();
      }
    }
  });
  inputEl.addEventListener('blur', () => {
    if (deleteArmed) { deleteArmed = false; renderChips(); }
    setTimeout(closePanel, 150);
  });

  renderChips();
  syncHidden();
}

Promise.all([
  fetch('/data/branchen-typen.json').then((r) => r.json()),
  fetch('/data/gemeinden.json').then((r) => r.json()),
]).then(([branchenTypen, gemeinden]) => {
  createCombo({
    inputEl: document.getElementById('branchenInput'),
    chipsEl: document.getElementById('branchenChips'),
    panelEl: document.getElementById('branchenPanel'),
    hiddenEl: document.getElementById('branchenHidden'),
    data: branchenTypen.map((b) => ({ value: b.de, label: b.de, group: b.categoryDe })),
    initial: INITIAL_BRANCHEN,
  });

  createCombo({
    inputEl: document.getElementById('staedteInput'),
    chipsEl: document.getElementById('staedteChips'),
    panelEl: document.getElementById('staedtePanel'),
    hiddenEl: document.getElementById('staedteHidden'),
    data: gemeinden.map((g) => ({ value: g.name, label: g.displayName, group: g.bundesland, sub: g.plz })),
    initial: INITIAL_STAEDTE,
  });
}).catch((err) => {
  console.error('Branchen-/Orte-Katalog konnte nicht geladen werden:', err);
});

const form = document.getElementById('scrapeForm');
const logCard = document.getElementById('logCard');
const logEl = document.getElementById('log');
const statusPill = document.getElementById('statusPill');
const startBtn = document.getElementById('startBtn');
const resultsCard = document.getElementById('resultsCard');
const leadsBody = document.getElementById('leadsBody');
const filterInput = document.getElementById('filterInput');
const emptyNote = document.getElementById('emptyNote');
const pagination = document.getElementById('pagination');
const pageInfo = document.getElementById('pageInfo');
const prevPageBtn = document.getElementById('prevPage');
const nextPageBtn = document.getElementById('nextPage');
const thRating = document.getElementById('thRating');
const checkWebsitesBtn = document.getElementById('checkWebsitesBtn');
const checkStatus = document.getElementById('checkStatus');

const PAGE_SIZE = 100;
let allLeads = [];
let filteredLeads = [];
let currentPage = 1;
let sortKey = null; // aktuell nur 'ratingCount' möglich
let sortDir = 1;
const websiteChecks = new Map(); // website-URL -> Check-Ergebnis (oder {checking:true})

function sortedFilteredLeads() {
  if (!sortKey) return filteredLeads;
  return [...filteredLeads].sort((a, b) => ((Number(a[sortKey]) || 0) - (Number(b[sortKey]) || 0)) * sortDir);
}

function checkBadge(website) {
  if (!website) return '';
  const result = websiteChecks.get(website);
  if (!result) return '<span class="badge check-pending" title="Noch nicht geprüft">– prüfen</span>';
  if (result.checking) return '<span class="badge check-checking">⏳ prüft …</span>';
  const verdict = result.verdict || 'unklar';
  const cls = 'check-' + verdict.replace(/\s+/g, '-');
  const icon = verdict === 'gut' ? '🟢' : verdict === 'unklar' ? '🟡' : '🔴';
  return '<span class="badge ' + cls + '" title="' + escapeHtml(result.reason || '') + '">' + icon + ' ' + escapeHtml(verdict) + '</span>';
}

function renderLeads(leads) {
  leadsBody.innerHTML = leads.map((l) => {
    const noSite = l.status === 'KEINE Website';
    return '<tr class="' + (noSite ? 'prio' : '') + '">' +
      '<td>' + escapeHtml(l.firma) + '</td>' +
      '<td>' + escapeHtml(l.branchen) + '</td>' +
      '<td>' + escapeHtml(l.stadt) + '</td>' +
      '<td>' + escapeHtml(l.telefon || '–') + '</td>' +
      '<td class="website">' + (l.website ? '<a href="' + escapeHtml(l.website) + '" target="_blank" rel="noopener">' + escapeHtml(l.website.replace(/^https?:\\/\\//, '')) + '</a>' : '–') + '</td>' +
      '<td class="maps">' + (l.googleMaps ? '<a href="' + escapeHtml(l.googleMaps) + '" target="_blank" rel="noopener">Karte öffnen</a>' : '–') + '</td>' +
      '<td>' + (l.rating ? l.rating + ' ★ (' + l.ratingCount + ')' : '–') + '</td>' +
      '<td>' + (noSite ? '<span class="badge no-site">Ohne Website</span>' : '<span class="badge has-site">Hat Website</span>') + '</td>' +
      '<td>' + (l.eroeffnung ? '<span class="badge future-opening" title="Eröffnet erst an diesem Datum, noch nicht in Betrieb">🔜 ' + escapeHtml(l.eroeffnung) + '</span>' : '–') + '</td>' +
      '<td>' + (noSite ? '–' : checkBadge(l.website)) + '</td>' +
      '</tr>';
  }).join('');
  emptyNote.style.display = leads.length ? 'none' : 'block';
}

function renderPage() {
  const list = sortedFilteredLeads();
  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  currentPage = Math.min(Math.max(1, currentPage), totalPages);
  const start = (currentPage - 1) * PAGE_SIZE;
  renderLeads(list.slice(start, start + PAGE_SIZE));
  pageInfo.textContent = 'Seite ' + currentPage + ' / ' + totalPages + ' · ' + list.length + ' Treffer';
  prevPageBtn.disabled = currentPage <= 1;
  nextPageBtn.disabled = currentPage >= totalPages;
  pagination.style.display = list.length > PAGE_SIZE ? 'flex' : 'none';
}

function applyFilter() {
  const q = filterInput.value.trim().toLowerCase();
  filteredLeads = !q ? allLeads : allLeads.filter((l) =>
    (l.firma + ' ' + l.stadt + ' ' + l.branchen).toLowerCase().includes(q)
  );
  currentPage = 1;
  renderPage();
}

filterInput.addEventListener('input', () => { checkStatus.textContent = ''; applyFilter(); });
prevPageBtn.addEventListener('click', () => { currentPage--; checkStatus.textContent = ''; renderPage(); });
nextPageBtn.addEventListener('click', () => { currentPage++; checkStatus.textContent = ''; renderPage(); });

thRating.addEventListener('click', () => {
  sortDir = sortKey === 'ratingCount' ? sortDir * -1 : 1;
  sortKey = 'ratingCount';
  thRating.querySelector('.sort-arrow').textContent = sortDir === 1 ? '▲' : '▼';
  currentPage = 1;
  renderPage();
});

checkWebsitesBtn.addEventListener('click', async () => {
  const list = sortedFilteredLeads();
  const start = (currentPage - 1) * PAGE_SIZE;
  const pageItems = list.slice(start, start + PAGE_SIZE);
  const urls = [...new Set(pageItems.map((l) => l.website).filter(Boolean))];

  if (!urls.length) {
    checkStatus.textContent = 'Keine Websites auf dieser Seite.';
    return;
  }

  checkWebsitesBtn.disabled = true;
  urls.forEach((u) => websiteChecks.set(u, { checking: true }));
  renderPage();
  let done = 0;
  checkStatus.textContent = '0 / ' + urls.length + ' geprüft …';

  try {
    const res = await fetch('/check-websites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls }),
    });
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done: streamDone, value } = await reader.read();
      if (streamDone) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf('\\n')) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line) continue;
        const result = JSON.parse(line);
        if (result.url) {
          websiteChecks.set(result.url, result);
          done++;
          checkStatus.textContent = done + ' / ' + urls.length + ' geprüft …';
          renderPage();
        }
      }
    }
    checkStatus.textContent = done + ' / ' + urls.length + ' geprüft.';
  } catch (err) {
    checkStatus.textContent = 'Fehler beim Prüfen: ' + err.message;
  } finally {
    checkWebsitesBtn.disabled = false;
  }
});

async function loadResults({ forceShow = false } = {}) {
  const res = await fetch('/leads.json');
  if (!res.ok) return;
  allLeads = await res.json();
  websiteChecks.clear();
  sortKey = null;
  sortDir = 1;
  thRating.querySelector('.sort-arrow').textContent = '';
  checkStatus.textContent = '';
  document.getElementById('statTotal').textContent = allLeads.length;
  document.getElementById('statNoSite').textContent = allLeads.filter(l => l.status === 'KEINE Website').length;
  document.getElementById('statSite').textContent = allLeads.filter(l => l.status !== 'KEINE Website').length;
  filterInput.value = '';
  applyFilter();
  if (allLeads.length > 0 || forceShow) {
    resultsCard.style.display = 'block';
  }
}

// Zeigt beim Öffnen der Seite direkt den zuletzt exportierten Stand (neueste
// Datei im output-Ordner), auch ohne dass in diesem Server-Prozess schon ein
// Lauf gestartet wurde.
loadResults();

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  logCard.style.display = 'block';
  logEl.textContent = '';
  resultsCard.style.display = 'none';
  statusPill.style.display = 'inline-flex';
  startBtn.disabled = true;
  startBtn.textContent = 'Läuft …';

  const fd = new FormData(form);
  const payload = {
    branchen: fd.get('branchen'),
    staedte: fd.get('staedte'),
    radiusKm: fd.get('radiusKm'),
    dryRun: fd.get('dryRun') === 'on',
    force: fd.get('force') === 'on',
    excludeClosedBusinesses: fd.get('excludeClosed') === 'on',
  };

  try {
    const res = await fetch('/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok && res.status === 409) {
      logEl.textContent = await res.text();
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      logEl.textContent += decoder.decode(value, { stream: true });
      logEl.scrollTop = logEl.scrollHeight;
    }

    if (!payload.dryRun) {
      await loadResults({ forceShow: true });
    }
  } catch (err) {
    logEl.textContent += '\\n❌ Fehler: ' + err.message;
  } finally {
    statusPill.style.display = 'none';
    startBtn.disabled = false;
    startBtn.textContent = 'Lauf starten';
  }
});
</script>
</body>
</html>`;
}

function serveStaticFile(res, filePath, contentType) {
  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  res.writeHead(200, { "Content-Type": contentType, "Cache-Control": "public, max-age=86400" });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url, true);

  if (req.method === "GET" && parsed.pathname === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(renderForm(THEMES.schuck));
    return;
  }

  if (req.method === "GET" && parsed.pathname === "/mysales") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(renderForm(THEMES.mysales));
    return;
  }

  if (req.method === "GET" && parsed.pathname === "/brand/logo.png") {
    serveStaticFile(res, path.join(BRAND_DIR, "logo.png"), "image/png");
    return;
  }

  if (req.method === "GET" && parsed.pathname === "/brand/icon.png") {
    serveStaticFile(res, path.join(BRAND_DIR, "icon.png"), "image/png");
    return;
  }

  if (req.method === "GET" && parsed.pathname === "/brand/mysales-logo.webp") {
    serveStaticFile(res, path.join(BRAND_DIR, "mysales-logo.webp"), "image/webp");
    return;
  }

  if (req.method === "GET" && parsed.pathname === "/brand/mysales-icon.png") {
    serveStaticFile(res, path.join(BRAND_DIR, "mysales-icon.png"), "image/png");
    return;
  }

  if (req.method === "GET" && parsed.pathname === "/data/branchen-typen.json") {
    serveStaticFile(res, path.join(DATA_DIR, "branchen-typen.json"), "application/json; charset=utf-8");
    return;
  }

  if (req.method === "GET" && parsed.pathname === "/data/gemeinden.json") {
    serveStaticFile(res, path.join(DATA_DIR, "gemeinden.json"), "application/json; charset=utf-8");
    return;
  }

  if (req.method === "GET" && parsed.pathname === "/leads.json") {
    const latest = getLatestOutputFile();
    if (!latest) {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end("[]");
      return;
    }
    readLeadsFromExcel(latest)
      .then((rows) => {
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify(rows));
      })
      .catch((err) => {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(`Fehler beim Lesen von ${path.basename(latest)}: ${err.message}`);
      });
    return;
  }

  if (req.method === "GET" && parsed.pathname === "/download") {
    const latest = getLatestOutputFile();
    if (!latest) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Noch keine Datei vorhanden - erst einen Lauf starten.");
      return;
    }
    res.writeHead(200, {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${path.basename(latest)}"`,
    });
    fs.createReadStream(latest).pipe(res);
    return;
  }

  if (req.method === "POST" && parsed.pathname === "/run") {
    if (isRunning) {
      res.writeHead(409, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Es läuft bereits ein Scrape-Vorgang. Bitte warten, bis der fertig ist.");
      return;
    }

    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", async () => {
      isRunning = true;
      res.writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8",
        "Transfer-Encoding": "chunked",
      });

      try {
        const payload = JSON.parse(body);
        const settings = {
          branchen: splitList(payload.branchen),
          staedte: splitList(payload.staedte),
          radiusKm: Number(payload.radiusKm) || config.defaultRadiusKm,
          dryRun: !!payload.dryRun,
          force: !!payload.force,
          excludeClosedBusinesses: !!payload.excludeClosedBusinesses,
        };

        await runScrape(settings, {
          log: (msg) => res.write(msg + "\n"),
        });
      } catch (err) {
        res.write(`\n❌ Fehler: ${err.message}\n`);
      } finally {
        isRunning = false;
        res.end();
      }
    });
    return;
  }

  if (req.method === "POST" && parsed.pathname === "/check-websites") {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", async () => {
      res.writeHead(200, {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Transfer-Encoding": "chunked",
      });

      try {
        const payload = JSON.parse(body);
        // Begrenzung auf 200 pro Anfrage: schützt vor versehentlich riesigen
        // Batches (Web-UI schickt ohnehin nur die aktuell sichtbare Seite,
        // max. PAGE_SIZE=100 URLs).
        const urls = Array.from(
          new Set(Array.isArray(payload.urls) ? payload.urls.filter(Boolean) : [])
        ).slice(0, 200);

        await checkWebsites(urls, (result) => {
          res.write(JSON.stringify(result) + "\n");
        });
      } catch (err) {
        res.write(JSON.stringify({ error: err.message }) + "\n");
      } finally {
        res.end();
      }
    });
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not found");
});

server.listen(PORT, () => {
  console.log(`\n🔍 Lead-Scraper Web-UI läuft auf http://localhost:${PORT}\n`);
});
