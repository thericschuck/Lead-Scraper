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
const { readLeadsFromExcel, exportRowsToBuffer } = require("./src/exportExcel");
const { checkWebsites } = require("./src/websiteCheck");
const { auditLeads } = require("./src/websiteAudit");
const { enrichRows } = require("./src/leadEnrich");
const { computeScore } = require("./src/leadScore");
const { auditDomain } = require("./src/leadClassify");
const callStore = require("./src/callStore");

const PORT = process.env.PORT || 3000;

let isRunning = false;
let isAuditing = false; // nur eine KI-Analyse gleichzeitig (Browser + Audit-Cache-Datei)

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
      logoHeight: "120px",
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
        bg: "#0c0b1a", // tiefes Indigo statt Schwarz, passt zum Akzent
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
    background:
      radial-gradient(ellipse 60% 40% at 50% 0%, rgba(var(--accent-rgb),0.22) 0%, transparent 70%),
      radial-gradient(ellipse 70% 55% at 50% 55%, rgba(var(--accent-rgb),0.07) 0%, transparent 70%);
  }
  .atmo-vignette {
    position: fixed; inset: 0; z-index: -2; pointer-events: none;
    background: radial-gradient(ellipse 100% 100% at 50% 50%, transparent 35%, rgba(0,0,0,0.38) 100%);
  }

  header.hero { text-align: center; margin-bottom: 40px; }
  header.hero img { height: ${theme.logoHeight}; width: auto; display: block; margin-left: auto; margin-right: auto; }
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

  textarea, input[type=number], #filterInput {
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

  /* ── Mehrfachauswahl (Branchen/Orte): Dropdown mit Checkbox-Liste ──── */
  .ms { position: relative; }
  .ms-trigger {
    all: unset; box-sizing: border-box; width: 100%; display: flex; align-items: center; gap: 10px;
    padding: 11px 13px; border-radius: 10px; border: 1px solid var(--panel-border);
    background: var(--input-bg); color: var(--text); font-size: 0.92rem; cursor: pointer;
  }
  .ms-trigger:focus-visible, .ms.open .ms-trigger { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
  .ms-count {
    flex: none; min-width: 26px; text-align: center; padding: 2px 8px; border-radius: 999px;
    background: var(--accent-soft); color: var(--accent-text); font-size: 0.76rem; font-weight: 700;
  }
  .ms-summary { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-muted); }
  .ms-caret { flex: none; color: var(--text-muted); font-size: 0.8rem; }
  .ms-panel {
    display: none; position: absolute; left: 0; right: 0; top: calc(100% + 6px); z-index: 30;
    background: var(--bg); border: 1px solid var(--panel-border); border-radius: 10px;
    backdrop-filter: blur(16px); box-shadow: 0 16px 36px rgba(0,0,0,0.45);
  }
  .ms.open .ms-panel { display: block; }
  .ms-search, .ms-search:focus {
    display: block; width: 100%; box-sizing: border-box; border: 0; border-bottom: 1px solid var(--panel-border);
    border-radius: 10px 10px 0 0; background: transparent; padding: 12px 14px; color: var(--text);
    font: inherit; font-size: 0.9rem; outline: none; box-shadow: none;
  }
  .ms-actions { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--panel-border); flex-wrap: wrap; }
  .ms-actions button {
    all: unset; cursor: pointer; padding: 4px 10px; border-radius: 7px; border: 1px solid var(--panel-border);
    color: var(--text); font-size: 0.76rem; font-weight: 600;
  }
  .ms-actions button:hover { border-color: var(--accent); color: var(--accent); }
  .ms-actions button:disabled { opacity: 0.4; cursor: not-allowed; border-color: var(--panel-border); color: var(--text); }
  .ms-actions .ms-hint { margin-left: auto; color: var(--text-faint); font-size: 0.74rem; }
  .ms-list { max-height: 320px; overflow-y: auto; }
  .ms-group {
    display: flex; align-items: center; justify-content: space-between; padding: 8px 14px 4px;
    position: sticky; top: 0; background: var(--bg); font-size: 0.66rem; text-transform: uppercase;
    letter-spacing: 0.06em; color: var(--accent); font-weight: 700; z-index: 1;
  }
  .ms-group button { all: unset; cursor: pointer; text-transform: none; letter-spacing: 0; font-weight: 600; color: var(--text-muted); font-size: 0.72rem; }
  .ms-group button:hover { color: var(--accent); }
  .ms-row { display: flex; align-items: center; gap: 10px; padding: 8px 14px; cursor: pointer; font-size: 0.85rem; color: var(--text); }
  .ms-row input { flex: none; width: 16px; height: 16px; margin: 0; padding: 0; accent-color: var(--accent); pointer-events: none; }
  .ms-row .sub { color: var(--text-faint); font-size: 0.74rem; margin-left: 6px; }
  .ms-row.active, .ms-row:hover { background: var(--accent-soft); }
  .ms-row.ms-add { color: var(--accent); font-weight: 600; }
  .ms-empty { padding: 14px; color: var(--text-faint); font-size: 0.82rem; }
  td.sel, th.sel { width: 34px; padding-right: 0; }
  td.sel input, th.sel input { accent-color: var(--accent); cursor: pointer; }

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
  /* Ergebnis-Karte breiter als der Formular-Container (900px): die Tabelle hat 14 Spalten
     (KI-Analyse + Anruf liegen ganz rechts) und soll ohne Quer-Scrollen lesbar sein. */
  #resultsCard { width: min(1600px, calc(100vw - 60px)); margin-left: 50%; transform: translateX(-50%); }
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
  button.btn-outline {
    display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 10px;
    border: 1px solid var(--panel-border); color: var(--text); background: none; font-family: inherit;
    font-size: 0.82rem; font-weight: 600; white-space: nowrap; cursor: pointer;
    transition: border-color 0.15s ease, color 0.15s ease;
  }
  button.btn-outline:hover:not(:disabled) { border-color: var(--accent); color: var(--accent); }

  .table-wrap { overflow-x: auto; border: 1px solid var(--panel-border); border-radius: 10px; background: var(--table-bg); }
  table { width: 100%; border-collapse: collapse; font-size: 0.84rem; }
  thead th {
    text-align: left; padding: 11px 10px; background: var(--thead-bg);
    color: var(--text-muted); font-size: 0.72rem; text-transform: uppercase;
    letter-spacing: 0.05em; font-weight: 600; position: sticky; top: 0;
    border-bottom: 1px solid var(--panel-border);
  }
  thead th.sortable { cursor: pointer; user-select: none; white-space: nowrap; }
  thead th.sortable:hover { color: var(--accent); }
  thead th.sortable .sort-arrow { font-size: 0.9em; opacity: 0.7; }
  tbody td { padding: 11px 10px; border-bottom: 1px solid rgba(255,255,255,0.07); vertical-align: top; color: var(--text); }
  tbody tr:last-child td { border-bottom: none; }
  tbody tr:hover { background: rgba(255,255,255,0.04); }
  tbody tr.prio td:first-child { box-shadow: inset 3px 0 0 var(--accent); }
  td.website a { color: var(--text-muted); text-decoration: none; }
  td.website a:hover { color: var(--accent); }
  /* Schmale Fenster: unwichtigste Spalten ausblenden (Branche, Karte, Eröffnet demnächst),
     damit KI-Analyse + Anruf ohne Quer-Scrollen sichtbar bleiben. Spalte 1 = Checkbox. */
  @media (max-width: 1300px) {
    table thead th:nth-child(4), table tbody td:nth-child(4),
    table thead th:nth-child(8), table tbody td:nth-child(8),
    table thead th:nth-child(11), table tbody td:nth-child(11) { display: none; }
    tbody tr.detail td { display: table-cell; }
  }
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
  .badge.prio-high { background: var(--accent-soft); color: var(--accent-text); }
  .badge.prio-mid { background: var(--status-unklar-bg); color: var(--status-unklar-text); }
  .badge.prio-low { background: rgba(255,255,255,0.06); color: var(--text-muted); }
  .badge.ki { cursor: pointer; }
  .badge.ki-high { background: var(--status-schlecht-bg); color: var(--status-schlecht-text); }
  .badge.ki-mid { background: var(--status-unklar-bg); color: var(--status-unklar-text); }
  .badge.ki-low { background: var(--status-gut-bg); color: var(--status-gut-text); }
  tbody tr.done { opacity: 0.45; }
  tbody tr.detail td { background: rgba(255,255,255,0.03); padding: 14px 18px; }
  .ki-detail { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px 24px; font-size: 0.82rem; line-height: 1.5; }
  .ki-detail h4 { margin: 0 0 4px; font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); font-weight: 600; }
  .ki-detail ul { margin: 0; padding-left: 16px; }
  .ki-detail .hook { grid-column: 1 / -1; padding: 10px 12px; border-radius: 8px; background: var(--accent-soft); color: var(--accent-text); }
  select.call-select, input.call-note {
    background: rgba(255,255,255,0.06); border: 1px solid var(--panel-border); color: var(--text);
    border-radius: 8px; padding: 5px 8px; font-family: inherit; font-size: 0.78rem; width: 100%; min-width: 120px;
  }
  input.call-note { margin-top: 5px; }
  #statusFilter, #kiFilter, #typFilter { width: auto; min-width: 150px; }
  .empty-note { color: var(--text-muted); font-size: 0.88rem; padding: 8px 2px 0; }

  .table-actions { display: flex; align-items: center; gap: 14px; margin-top: 14px; flex-wrap: wrap; }
  .table-actions button.btn-outline { background: none; font-family: inherit; cursor: pointer; }
  .table-actions button.btn-outline:disabled { opacity: 0.45; cursor: not-allowed; }
  .check-status { font-size: 0.78rem; color: var(--text-muted); }
  .audit-box {
    display: flex; align-items: center; gap: 12px 14px; flex-wrap: wrap; margin-top: 14px; margin-bottom: 16px;
    padding: 14px 16px; border: 1px solid var(--panel-border); border-radius: 10px; background: var(--stat-bg);
  }
  .audit-title { font-weight: 600; font-size: 0.88rem; display: flex; flex-direction: column; gap: 2px; flex: 1 1 240px; min-width: 0; }
  .audit-scope { font-weight: 400; font-size: 0.76rem; color: var(--text-muted); }
  .audit-limit { display: flex; align-items: center; gap: 8px; font-size: 0.8rem; color: var(--text-muted); }
  .audit-limit input[type=number] { width: 84px; padding: 8px 10px; }
  .audit-box button {
    font-family: inherit; font-size: 0.82rem; font-weight: 600; cursor: pointer; border-radius: 10px; padding: 9px 16px;
  }
  .audit-box .audit-secondary { background: none; color: var(--text); border: 1px solid var(--panel-border); }
  .audit-box .audit-secondary:hover { border-color: var(--accent); color: var(--accent); }
  .audit-box .audit-primary { background: var(--accent); color: var(--bg); border: 1px solid var(--accent); }
  .audit-box button:disabled { opacity: 0.45; cursor: not-allowed; }
  .audit-box .audit-primary.running { background: none; color: var(--accent); }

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

    <label class="field-label">Zielgruppen / Branchen <span class="field-hint">(Kategorie oder Suche, eigene Begriffe gehen auch)</span></label>
    <div class="ms" id="branchenMs"></div>
    <input type="hidden" name="branchen" id="branchenHidden">

    <label class="field-label">Orte <span class="field-hint">(Name oder PLZ suchen, eigene Begriffe gehen auch)</span></label>
    <div class="ms" id="staedteMs"></div>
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

    <div class="toggle-row">
      <div class="toggle-text">
        <strong>KI-Analyse neuer Leads</strong>
        <span>Bewertet bis zu ${config.maxAuditsPerRun} eigene Websites per Playwright + Claude (kostet Anthropic-Tokens)</span>
      </div>
      <label class="switch">
        <input type="checkbox" id="auditNew" name="auditNew">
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
    <div class="stat"><div class="n" id="statNoSite">0</div><div class="l">Ohne eigene Website</div></div>
    <div class="stat"><div class="n" id="statSite">0</div><div class="l">Mit Website</div></div>
  </div>
  <div class="results-toolbar">
    <input type="text" id="filterInput" placeholder="Filtern nach Firma, Ort, Branche …">
    <select id="statusFilter" class="call-select" title="Nach Anruf-Status filtern"></select>
    <select id="kiFilter" class="call-select" title="Nach KI-Analyse filtern">
      <option value="">KI: alle</option>
      <option value="done">KI: analysiert</option>
      <option value="todo">KI: noch nicht analysiert</option>
      <option value="high">KI: hoher Bedarf (7–10)</option>
      <option value="mid">KI: mittlerer Bedarf (4–6)</option>
      <option value="low">KI: geringer Bedarf (1–3)</option>
      <option value="error">KI: Fehler</option>
    </select>
    <select id="typFilter" class="call-select" title="Nach Website-Typ filtern">
      <option value="">Website: alle</option>
      <option value="keine">Keine Website</option>
      <option value="social">Nur Social/Verzeichnis</option>
      <option value="eigene">Eigene Website</option>
    </select>
    <a class="btn-outline" href="/download-full" id="downloadLink" title="Aktueller Stand inkl. Prio-Score, KI-Analyse und Anruf-Status">⬇ Als Excel herunterladen</a>
  </div>
  <div class="table-actions">
    <button type="button" class="btn-outline" id="checkWebsitesBtn">🔍 Schnell-Check</button>
    <button type="button" class="btn-outline" id="selAllBtn" title="Alle Leads, die der aktuelle Filter zeigt, auswählen">Alle gefilterten wählen</button>
    <button type="button" class="btn-outline" id="selClearBtn">Auswahl aufheben</button>
    <span id="selInfo" class="check-status"></span>
    <span id="checkStatus" class="check-status"></span>
  </div>
  <div class="audit-box">
    <div class="audit-title">🤖 Website-Auswertung (KI)
      <span class="audit-scope" id="auditScope"></span>
    </div>
    <label class="audit-limit">Anzahl Seiten
      <input type="number" id="auditLimit" min="1" value="10">
    </label>
    <button type="button" class="audit-secondary" id="auditAllBtn" title="Anzahl auf alle noch nicht analysierten Websites setzen">Alle offenen</button>
    <button type="button" class="audit-primary" id="auditBtn" title="Playwright öffnet jede eigene Website, Claude bewertet sie (kostet Anthropic-Tokens, Ergebnisse werden gecacht). Reihenfolge wie in der Tabelle.">🤖 Auswerten</button>
    <span id="auditStatus" class="check-status"></span>
  </div>
  <div class="table-wrap">
    <table>
      <thead>
        <tr>
          <th class="sel"><input type="checkbox" id="selectAll" title="Alle Zeilen dieser Seite (ab)wählen"></th>
          <th class="sortable" data-key="prio" id="thPrio" title="Prio-Score 0-100: keine/Social-Website, Relaunch-Bedarf (KI), bald eröffnend, Bewertungen, Telefon">Prio <span class="sort-arrow"></span></th>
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
          <th class="sortable" data-key="kiScore" title="KI-Relaunch-Bedarf 1-10: HÖHER = die Website ist schlechter = mehr Chance für uns. Klick sortiert; Badge zeigt Schwächen, Aufhänger, Angebote.">KI-Analyse <span class="sort-arrow"></span></th>
          <th>Anruf</th>
        </tr>
      </thead>
      <tbody id="leadsBody"></tbody>
    </table>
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

function createMultiSelect({ root, hiddenEl, data, initial, placeholder, browseAll, maxShown }) {
  const selected = [...initial];
  const norm = (s) => String(s || '').trim().toLowerCase();
  const isSel = (v) => selected.some((x) => norm(x) === norm(v));
  const inData = new Set(data.map((d) => norm(d.value)));
  let rows = [];      // aktuell gerenderte Zeilen: { value } oder { custom: true, value }
  let groups = [];    // Werte pro Gruppen-Kopf (für "Kategorie wählen")
  let matchAll = [];  // alle Treffer der aktuellen Suche (für "Alle gefundenen wählen")
  let highlighted = -1;

  root.innerHTML =
    '<button type="button" class="ms-trigger"><span class="ms-count">0</span><span class="ms-summary"></span><span class="ms-caret">▾</span></button>' +
    '<div class="ms-panel">' +
      '<input type="text" class="ms-search" placeholder="' + placeholder + '" autocomplete="off">' +
      '<div class="ms-actions"><button type="button" data-act="all">Alle gefundenen wählen</button><button type="button" data-act="none">Auswahl leeren</button><span class="ms-hint"></span></div>' +
      '<div class="ms-list"></div>' +
    '</div>';
  const trigger = root.querySelector('.ms-trigger');
  const countEl = root.querySelector('.ms-count');
  const summaryEl = root.querySelector('.ms-summary');
  const search = root.querySelector('.ms-search');
  const list = root.querySelector('.ms-list');
  const allBtn = root.querySelector('[data-act="all"]');
  const noneBtn = root.querySelector('[data-act="none"]');
  const hintEl = root.querySelector('.ms-hint');

  function sync() {
    hiddenEl.value = selected.join(', ');
    countEl.textContent = selected.length;
    summaryEl.textContent = selected.length
      ? selected.slice(0, 3).join(', ') + (selected.length > 3 ? ' … +' + (selected.length - 3) : '')
      : 'Nichts ausgewählt';
  }

  function setSelected(value, on) {
    const i = selected.findIndex((x) => norm(x) === norm(value));
    if (on && i < 0) selected.push(value);
    if (!on && i >= 0) selected.splice(i, 1);
  }

  function rowHtml(i, label, sub, checked, extraClass) {
    return '<div class="ms-row' + (extraClass ? ' ' + extraClass : '') + '" data-i="' + i + '">' +
      '<input type="checkbox" tabindex="-1"' + (checked ? ' checked' : '') + '>' +
      '<span>' + escapeHtml(label) + (sub ? '<span class="sub">' + escapeHtml(sub) + '</span>' : '') + '</span></div>';
  }

  function render() {
    const q = norm(search.value);
    const scroll = list.scrollTop;
    rows = [];
    groups = [];
    let html = '';

    const matches = data.filter((d) => !q || norm(d.label).includes(q) || norm(d.value).includes(q) || norm(d.sub).includes(q));
    matchAll = (q || browseAll) ? matches : [];

    if (q || browseAll) {
      const shown = matches.slice(0, maxShown);
      let lastGroup = null;
      shown.forEach((d) => {
        if (d.group && d.group !== lastGroup) {
          lastGroup = d.group;
          const vals = shown.filter((x) => x.group === d.group).map((x) => x.value);
          groups.push(vals);
          const allOn = vals.every(isSel);
          html += '<div class="ms-group"><span>' + escapeHtml(d.group) + '</span>' +
            (browseAll ? '<button type="button" data-group="' + (groups.length - 1) + '">' + (allOn ? 'Abwählen' : 'Alle wählen') + '</button>' : '') + '</div>';
        }
        rows.push({ value: d.value });
        html += rowHtml(rows.length - 1, d.label, d.sub, isSel(d.value));
      });
      // Eigene (nicht im Katalog stehende) Einträge, die zur Suche passen
      const custom = selected.filter((v) => !inData.has(norm(v)) && (!q || norm(v).includes(q)));
      if (custom.length) {
        html += '<div class="ms-group"><span>Eigene Einträge</span></div>';
        custom.forEach((v) => { rows.push({ value: v }); html += rowHtml(rows.length - 1, v, '', true); });
      }
      if (q && !inData.has(q) && !isSel(search.value.trim()) && !selected.some((v) => norm(v) === q)) {
        rows.push({ value: search.value.trim(), custom: true });
        html += rowHtml(rows.length - 1, '+ "' + search.value.trim() + '" als eigenen Begriff hinzufügen', '', false, 'ms-add');
      }
      if (!rows.length) html = '<div class="ms-empty">Keine Treffer.</div>';
      hintEl.textContent = matches.length > maxShown ? maxShown + ' von ' + matches.length + ' angezeigt' : matches.length + ' Treffer';
    } else {
      // Ohne Suche (große Kataloge): nur die bisherige Auswahl zeigen
      if (selected.length) {
        html += '<div class="ms-group"><span>Ausgewählt (' + selected.length + ')</span></div>';
        selected.forEach((v) => { rows.push({ value: v }); html += rowHtml(rows.length - 1, v, '', true); });
      } else {
        html = '<div class="ms-empty">Tippen zum Suchen …</div>';
      }
      hintEl.textContent = '';
    }

    list.innerHTML = html;
    list.scrollTop = scroll;
    highlighted = -1;
    allBtn.disabled = !(q && matches.length > 0 && matches.length <= 300);
    allBtn.title = q ? (matches.length > 300 ? 'Zu viele Treffer - Suche eingrenzen' : '') : 'Erst etwas suchen (oder Kategorie wählen)';
    noneBtn.disabled = !selected.length;
  }

  function toggleRow(i) {
    const r = rows[i];
    if (!r) return;
    setSelected(r.value, !isSel(r.value));
    if (r.custom) search.value = '';
    sync();
    render();
  }

  function open() {
    root.classList.add('open');
    render();
    search.focus();
  }
  function close() {
    root.classList.remove('open');
    search.value = '';
  }

  trigger.addEventListener('click', () => (root.classList.contains('open') ? close() : open()));
  document.addEventListener('mousedown', (e) => { if (!root.contains(e.target)) close(); });
  search.addEventListener('input', render);

  list.addEventListener('mousedown', (e) => e.preventDefault()); // Fokus bleibt im Suchfeld
  list.addEventListener('click', (e) => {
    const g = e.target.closest('[data-group]');
    if (g) {
      const vals = groups[Number(g.getAttribute('data-group'))] || [];
      const allOn = vals.every(isSel);
      vals.forEach((v) => setSelected(v, !allOn));
      sync();
      render();
      return;
    }
    const row = e.target.closest('.ms-row');
    if (row) toggleRow(Number(row.getAttribute('data-i')));
  });

  allBtn.addEventListener('click', () => { matchAll.forEach((d) => setSelected(d.value, true)); sync(); render(); });
  noneBtn.addEventListener('click', () => { selected.length = 0; sync(); render(); });

  search.addEventListener('keydown', (e) => {
    const els = list.querySelectorAll('.ms-row');
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!els.length) return;
      highlighted = (highlighted + (e.key === 'ArrowDown' ? 1 : -1) + els.length) % els.length;
      els.forEach((el, i) => el.classList.toggle('active', i === highlighted));
      els[highlighted].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlighted >= 0 && els[highlighted]) toggleRow(Number(els[highlighted].getAttribute('data-i')));
      else if (search.value.trim()) {
        const v = search.value.trim();
        const hit = data.find((d) => norm(d.value) === norm(v) || norm(d.label) === norm(v));
        setSelected(hit ? hit.value : v, true);
        search.value = '';
        sync();
        render();
      }
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      close();
    }
  });

  sync();
}

Promise.all([
  fetch('/data/branchen-typen.json').then((r) => r.json()),
  fetch('/data/gemeinden.json').then((r) => r.json()),
]).then(([branchenTypen, gemeinden]) => {
  createMultiSelect({
    root: document.getElementById('branchenMs'),
    hiddenEl: document.getElementById('branchenHidden'),
    data: branchenTypen.map((b) => ({ value: b.de, label: b.de, group: b.categoryDe })),
    initial: INITIAL_BRANCHEN,
    placeholder: 'Branche suchen …',
    browseAll: true,
    maxShown: 600,
  });

  // Doppelte Gemeindenamen (z.B. "Aach" in 2 Bundesländern) bekommen das Bundesland
  // angehängt - sonst würden beide Checkbox-Zeilen gemeinsam an-/abgehakt.
  const nameCount = new Map();
  gemeinden.forEach((g) => nameCount.set(g.name, (nameCount.get(g.name) || 0) + 1));
  createMultiSelect({
    root: document.getElementById('staedteMs'),
    hiddenEl: document.getElementById('staedteHidden'),
    data: gemeinden.map((g) => ({ value: nameCount.get(g.name) > 1 ? g.name + ' ' + g.bundesland : g.name, label: g.displayName, group: g.bundesland, sub: g.plz })),
    initial: INITIAL_STAEDTE,
    placeholder: 'Ort oder PLZ suchen …',
    browseAll: false,
    maxShown: 80,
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
const auditBtn = document.getElementById('auditBtn');
const auditLimit = document.getElementById('auditLimit');
const auditAllBtn = document.getElementById('auditAllBtn');
const auditScope = document.getElementById('auditScope');
const auditStatus = document.getElementById('auditStatus');
const statusFilter = document.getElementById('statusFilter');
const kiFilter = document.getElementById('kiFilter');
const typFilter = document.getElementById('typFilter');
const CALL_STATUSES = ${JSON.stringify(callStore.STATUSES)};
const expandedKeys = new Set(); // Lead-Keys mit aufgeklappter KI-Detailzeile
const COLS = 14;

statusFilter.innerHTML = '<option value="">Alle Anruf-Status</option>' +
  CALL_STATUSES.map((s) => '<option value="' + s + '">' + s + '</option>').join('');

const PAGE_SIZE = 100;
let allLeads = [];
let filteredLeads = [];
let currentPage = 1;
let sortKey = 'prio'; // 'prio' oder 'ratingCount'
let sortDir = -1;
const websiteChecks = new Map(); // website-URL -> Check-Ergebnis (oder {checking:true})

// KI-Zustand eines Leads: 'none' (keine eigene Website / nicht analysiert), 'error', 'done'
function kiState(l) {
  const a = l.audit;
  if (!a) return 'none';
  if (a.failed && !a.unreachable) return 'error';
  return 'done';
}
function kiScoreOf(l) {
  return kiState(l) === 'done' ? (Number(l.audit.relaunchBedarf) || 0) : -1;
}
function sortValue(l, key) {
  return key === 'kiScore' ? kiScoreOf(l) : (Number(l[key]) || 0);
}
function sortedFilteredLeads() {
  if (!sortKey) return filteredLeads;
  return [...filteredLeads].sort((a, b) => (sortValue(a, sortKey) - sortValue(b, sortKey)) * sortDir);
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

function prioBadge(l) {
  const p = l.prio || 0;
  const cls = p >= 70 ? 'prio-high' : p >= 45 ? 'prio-mid' : 'prio-low';
  return '<span class="badge ' + cls + '" title="' + escapeHtml((l.prioGruende || []).join(' · ')) + '">' + p + '</span>';
}

function kiBadge(l) {
  if (l.websiteTyp !== 'eigene') return '–';
  const a = l.audit;
  if (!a) return '<span class="badge check-pending" title="Noch nicht analysiert">–</span>';
  if (a.failed && !a.unreachable) return '<span class="badge check-schlecht" title="' + escapeHtml(a.error || 'Fehler') + '">⚠ Fehler</span>';
  const n = a.relaunchBedarf;
  const cls = n >= 7 ? 'ki-high' : n >= 4 ? 'ki-mid' : 'ki-low';
  return '<span class="badge ki ' + cls + '" data-toggle="' + escapeHtml(l.key) + '" title="Klicken für Details">🤖 ' + n + '/10 ▾</span>';
}

function bullets(items) {
  return (items && items.length) ? '<ul>' + items.map((i) => '<li>' + escapeHtml(i) + '</li>').join('') + '</ul>' : '<span style="color:var(--text-faint)">–</span>';
}

function detailRow(l) {
  const a = l.audit;
  return '<tr class="detail"><td colspan="' + COLS + '"><div class="ki-detail">' +
    (a.aufhaenger ? '<div class="hook"><h4>Gesprächsaufhänger</h4>' + escapeHtml(a.aufhaenger) + '</div>' : '') +
    '<div><h4>Schwächen</h4>' + bullets(a.schwaechen) + '</div>' +
    '<div><h4>Angebots-Ansätze</h4>' + bullets(a.angebot) + '</div>' +
    '<div><h4>Stärken (nicht kritisieren)</h4>' + bullets(a.staerken) + '</div>' +
    '<div><h4>Eindruck</h4>' + escapeHtml(a.gesamteindruck || '') +
      '<br><span style="color:var(--text-muted)">Design: ' + escapeHtml(a.designAlter || '?') + ' · Konfidenz: ' + escapeHtml(a.konfidenz || '?') + '</span>' +
      (a.ansprechpartner ? '<br><strong>Ansprechpartner:</strong> ' + escapeHtml(a.ansprechpartner) : '') + '</div>' +
    '</div></td></tr>';
}

function callCell(l) {
  const opts = CALL_STATUSES.map((s) => '<option' + (s === l.anrufStatus ? ' selected' : '') + '>' + s + '</option>').join('');
  return '<select class="call-select" data-key="' + escapeHtml(l.key) + '">' + opts + '</select>' +
    '<input class="call-note" data-key="' + escapeHtml(l.key) + '" placeholder="Notiz …" value="' + escapeHtml(l.notiz || '') + '">';
}

function renderLeads(leads) {
  leadsBody.innerHTML = leads.map((l) => {
    const noSite = l.status !== 'Hat Website';
    const statusBadge = l.status === 'KEINE Website'
      ? '<span class="badge no-site">Ohne Website</span>'
      : noSite ? '<span class="badge no-site" title="Bei Google ist nur ein Social-Media-/Branchenbuch-Profil als Website hinterlegt">Nur Social/Verz.</span>'
      : '<span class="badge has-site">Hat Website</span>';
    const done = l.anrufStatus === 'Kein Interesse';
    let html = '<tr class="' + (noSite ? 'prio ' : '') + (done ? 'done' : '') + '">' +
      '<td class="sel"><input type="checkbox" class="row-sel" data-key="' + escapeHtml(l.key) + '"' + (selectedKeys.has(l.key) ? ' checked' : '') + '></td>' +
      '<td>' + prioBadge(l) + '</td>' +
      '<td>' + escapeHtml(l.firma) + '</td>' +
      '<td>' + escapeHtml(l.branchen) + '</td>' +
      '<td>' + escapeHtml(l.stadt) + '</td>' +
      '<td>' + escapeHtml(l.telefon || '–') + '</td>' +
      '<td class="website">' + (l.website ? '<a href="' + escapeHtml(l.website) + '" target="_blank" rel="noopener">' + escapeHtml(l.website.replace(/^https?:\\/\\//, '')) + '</a>' : '–') + '</td>' +
      '<td class="maps">' + (l.googleMaps ? '<a href="' + escapeHtml(l.googleMaps) + '" target="_blank" rel="noopener">Karte öffnen</a>' : '–') + '</td>' +
      '<td>' + (l.rating ? l.rating + ' ★ (' + l.ratingCount + ')' : '–') + '</td>' +
      '<td>' + statusBadge + '</td>' +
      '<td>' + (l.eroeffnung ? '<span class="badge future-opening" title="Eröffnet erst an diesem Datum, noch nicht in Betrieb">🔜 ' + escapeHtml(l.eroeffnung) + '</span>' : '–') + '</td>' +
      '<td>' + (l.websiteTyp === 'eigene' ? checkBadge(l.website) : '–') + '</td>' +
      '<td>' + kiBadge(l) + '</td>' +
      '<td>' + callCell(l) + '</td>' +
      '</tr>';
    if (l.audit && !(l.audit.failed && !l.audit.unreachable) && expandedKeys.has(l.key)) html += detailRow(l);
    return html;
  }).join('');
  emptyNote.style.display = leads.length ? 'none' : 'block';
}

function renderPage() {
  const list = sortedFilteredLeads();
  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  currentPage = Math.min(Math.max(1, currentPage), totalPages);
  const start = (currentPage - 1) * PAGE_SIZE;
  renderLeads(list.slice(start, start + PAGE_SIZE));
  updateActionLabels();
  pageInfo.textContent = 'Seite ' + currentPage + ' / ' + totalPages + ' · ' + list.length + ' Treffer';
  prevPageBtn.disabled = currentPage <= 1;
  nextPageBtn.disabled = currentPage >= totalPages;
  pagination.style.display = list.length > PAGE_SIZE ? 'flex' : 'none';
}

function applyFilter() {
  const q = filterInput.value.trim().toLowerCase();
  const st = statusFilter.value;
  const ki = kiFilter.value;
  const typ = typFilter.value;
  filteredLeads = allLeads.filter((l) => {
    if (q && !(l.firma + ' ' + l.stadt + ' ' + l.branchen).toLowerCase().includes(q)) return false;
    if (st && l.anrufStatus !== st) return false;
    if (typ && l.websiteTyp !== typ) return false;
    if (ki) {
      const state = kiState(l);
      const n = kiScoreOf(l);
      if (ki === 'done' && state !== 'done') return false;
      if (ki === 'todo' && !(l.websiteTyp === 'eigene' && state === 'none')) return false;
      if (ki === 'error' && state !== 'error') return false;
      if (ki === 'high' && !(state === 'done' && n >= 7)) return false;
      if (ki === 'mid' && !(state === 'done' && n >= 4 && n <= 6)) return false;
      if (ki === 'low' && !(state === 'done' && n <= 3)) return false;
    }
    return true;
  });
  currentPage = 1;
  renderPage();
}

filterInput.addEventListener('input', () => { checkStatus.textContent = ''; applyFilter(); });
statusFilter.addEventListener('change', () => { checkStatus.textContent = ''; applyFilter(); });
kiFilter.addEventListener('change', () => { checkStatus.textContent = ''; applyFilter(); });
typFilter.addEventListener('change', () => { checkStatus.textContent = ''; applyFilter(); });
prevPageBtn.addEventListener('click', () => { currentPage--; checkStatus.textContent = ''; renderPage(); });
nextPageBtn.addEventListener('click', () => { currentPage++; checkStatus.textContent = ''; renderPage(); });

function updateSortArrows() {
  document.querySelectorAll('th.sortable').forEach((th) => {
    th.querySelector('.sort-arrow').textContent =
      th.getAttribute('data-key') === sortKey ? (sortDir === 1 ? '▲' : '▼') : '';
  });
}

document.querySelectorAll('th.sortable').forEach((th) => {
  th.addEventListener('click', () => {
    const key = th.getAttribute('data-key');
    // Prio zuerst absteigend (höchste oben), Rating zuerst aufsteigend (wenige Bewertungen oben).
    sortDir = sortKey === key ? sortDir * -1 : (key === 'prio' || key === 'kiScore' ? -1 : 1);
    sortKey = key;
    updateSortArrows();
    currentPage = 1;
    renderPage();
  });
});

// KI-Detailzeile auf-/zuklappen (Event-Delegation, Tabelle wird oft neu gerendert)
leadsBody.addEventListener('click', (e) => {
  const el = e.target.closest('[data-toggle]');
  if (!el) return;
  const key = el.getAttribute('data-toggle');
  if (expandedKeys.has(key)) expandedKeys.delete(key); else expandedKeys.add(key);
  renderPage();
});

function applyFilterKeepPage() {
  const page = currentPage;
  applyFilter();
  currentPage = page;
  renderPage();
}

// Anruf-Status/Notiz speichern (data/call-status.json)
async function saveCall(key, patch) {
  allLeads.forEach((l) => { if (l.key === key) Object.assign(l, patch); });
  const body = { key: key };
  if (patch.anrufStatus !== undefined) body.status = patch.anrufStatus;
  if (patch.notiz !== undefined) body.notiz = patch.notiz;
  try {
    const res = await fetch('/call-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(await res.text());
  } catch (err) {
    checkStatus.textContent = 'Anruf-Status nicht gespeichert: ' + err.message;
  }
}
leadsBody.addEventListener('change', (e) => {
  const t = e.target;
  if (t.classList.contains('call-select')) {
    saveCall(t.getAttribute('data-key'), { anrufStatus: t.value });
    // Neu rendern, wenn ein Status-Filter aktiv ist (Zeile fällt ggf. raus) oder die Zeile ausgegraut wird
    applyFilterKeepPage();
  } else if (t.classList.contains('call-note')) {
    saveCall(t.getAttribute('data-key'), { notiz: t.value });
  }
});

// ── Auswahl + Aktionen auf der ganzen Liste ─────────────────────────────
// Ohne Haken gelten Schnell-Check und KI-Analyse für ALLE gefilterten Leads
// (nicht nur die sichtbare Seite), mit Haken nur für die Auswahl.
const selectedKeys = new Set();
const selectAll = document.getElementById('selectAll');
const selAllBtn = document.getElementById('selAllBtn');
const selClearBtn = document.getElementById('selClearBtn');
const selInfo = document.getElementById('selInfo');
const AUDIT_CHUNK = ${config.maxAuditsPerRequest};
const CHECK_CHUNK = 100;
let activeAbort = null;

function scopeLeads() {
  return selectedKeys.size ? allLeads.filter((l) => selectedKeys.has(l.key)) : sortedFilteredLeads();
}
function needsAudit(l) {
  return l.websiteTyp === 'eigene' && (!l.audit || (l.audit.failed && !l.audit.unreachable));
}
function uniqueSites(list) {
  const seen = new Set();
  return list.filter((l) => {
    if (l.websiteTyp !== 'eigene' || seen.has(l.website)) return false;
    seen.add(l.website);
    return true;
  });
}

function updateActionLabels() {
  const pageRows = sortedFilteredLeads().slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  selectAll.checked = pageRows.length > 0 && pageRows.every((l) => selectedKeys.has(l.key));
  if (activeAbort) return;
  const scope = scopeLeads();
  const sites = uniqueSites(scope);
  const todo = uniqueSites(scope.filter(needsAudit));
  checkWebsitesBtn.textContent = '🔍 Schnell-Check (' + sites.length + ')';
  const limit = Math.max(1, parseInt(auditLimit.value, 10) || 1);
  auditLimit.max = Math.max(1, todo.length);
  auditBtn.textContent = '🤖 ' + Math.min(limit, todo.length) + ' auswerten';
  auditBtn.disabled = todo.length === 0;
  auditScope.textContent = todo.length + ' offen von ' + sites.length + ' Websites · ' +
    (selectedKeys.size ? 'in der Auswahl' : 'in der aktuellen Liste') + ' · Reihenfolge wie Tabelle';
  selInfo.textContent = selectedKeys.size
    ? selectedKeys.size + ' ausgewählt – Aktionen gelten nur dafür'
    : 'Keine Auswahl – Aktionen gelten für alle ' + filteredLeads.length + ' gefilterten Leads';
}

auditLimit.addEventListener('input', updateActionLabels);
auditAllBtn.addEventListener('click', () => {
  auditLimit.value = Math.max(1, uniqueSites(scopeLeads().filter(needsAudit)).length);
  updateActionLabels();
});

leadsBody.addEventListener('change', (e) => {
  const t = e.target;
  if (!t.classList.contains('row-sel')) return;
  if (t.checked) selectedKeys.add(t.getAttribute('data-key')); else selectedKeys.delete(t.getAttribute('data-key'));
  updateActionLabels();
});
selectAll.addEventListener('change', () => {
  const pageRows = sortedFilteredLeads().slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  pageRows.forEach((l) => { if (selectAll.checked) selectedKeys.add(l.key); else selectedKeys.delete(l.key); });
  renderPage();
});
selAllBtn.addEventListener('click', () => { filteredLeads.forEach((l) => selectedKeys.add(l.key)); renderPage(); });
selClearBtn.addEventListener('click', () => { selectedKeys.clear(); renderPage(); });

async function streamNdjson(url, body, onObj, signal) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: signal,
  });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf('\\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (line) onObj(JSON.parse(line));
    }
  }
}

checkWebsitesBtn.addEventListener('click', async () => {
  if (activeAbort) { activeAbort.abort(); return; }
  const urls = uniqueSites(scopeLeads()).map((l) => l.website);
  if (!urls.length) { checkStatus.textContent = 'Keine Websites im Umfang.'; return; }

  activeAbort = new AbortController();
  checkWebsitesBtn.textContent = '⏹ Abbrechen';
  auditBtn.disabled = true;
  urls.forEach((u) => websiteChecks.set(u, { checking: true }));
  renderPage();
  let done = 0;
  checkStatus.textContent = '0 / ' + urls.length + ' geprüft …';

  try {
    for (let i = 0; i < urls.length; i += CHECK_CHUNK) {
      await streamNdjson('/check-websites', { urls: urls.slice(i, i + CHECK_CHUNK) }, (r) => {
        if (r.url) {
          websiteChecks.set(r.url, r);
          done++;
          checkStatus.textContent = done + ' / ' + urls.length + ' geprüft …';
          renderPage();
        }
      }, activeAbort.signal);
    }
    checkStatus.textContent = done + ' / ' + urls.length + ' geprüft.';
  } catch (err) {
    checkStatus.textContent = err.name === 'AbortError'
      ? 'Abgebrochen nach ' + done + ' von ' + urls.length + '.'
      : 'Fehler beim Prüfen: ' + err.message;
    urls.forEach((u) => { const c = websiteChecks.get(u); if (c && c.checking) websiteChecks.delete(u); });
  } finally {
    activeAbort = null;
    auditBtn.disabled = false;
    renderPage();
  }
});

auditBtn.addEventListener('click', async () => {
  if (activeAbort) { activeAbort.abort(); return; }
  const open = uniqueSites(scopeLeads().filter(needsAudit));
  if (!open.length) {
    auditStatus.textContent = 'Im Umfang gibt es nichts (Neues) zu analysieren.';
    return;
  }
  const limit = Math.max(1, parseInt(auditLimit.value, 10) || 1);
  const todo = open.slice(0, limit);
  if (!confirm(todo.length + ' Websites per KI analysieren?\\n\\nPlaywright öffnet jede Seite, Claude bewertet sie (kostet Anthropic-Tokens, dauert ca. 15-30 s pro Website). Läuft in Blöcken à ' + AUDIT_CHUNK + ', Ergebnisse werden gecacht, Abbrechen jederzeit möglich.')) return;

  activeAbort = new AbortController();
  auditBtn.textContent = '⏹ Abbrechen';
  auditBtn.classList.add('running');
  auditBtn.disabled = false;
  auditLimit.disabled = true;
  auditAllBtn.disabled = true;
  checkWebsitesBtn.disabled = true;
  let done = 0;
  let failedMsg = '';
  auditStatus.textContent = 'KI-Analyse läuft … 0 / ' + todo.length;

  try {
    for (let i = 0; i < todo.length && !failedMsg; i += AUDIT_CHUNK) {
      const chunk = todo.slice(i, i + AUDIT_CHUNK).map((l) => ({
        website: l.website, firma: l.firma, branchen: l.branchen, stadt: l.stadt,
        telefon: l.telefon, ratingCount: l.ratingCount, eroeffnung: l.eroeffnung,
      }));
      await streamNdjson('/audit-websites', { leads: chunk }, (r) => {
        if (r.error) { failedMsg = r.error; return; }
        if (r.audit) {
          allLeads.forEach((l) => {
            if (l.website === r.website) { l.audit = r.audit; l.prio = r.prio; l.prioGruende = r.prioGruende; }
          });
          done++;
          auditStatus.textContent = 'KI-Analyse läuft … ' + done + ' / ' + todo.length;
          renderPage();
        }
      }, activeAbort.signal);
    }
    auditStatus.textContent = failedMsg
      ? 'Fehler: ' + failedMsg + (done ? ' (' + done + ' davor analysiert)' : '')
      : done + ' Websites analysiert. Klick auf das 🤖-Badge zeigt die Details.';
  } catch (err) {
    auditStatus.textContent = err.name === 'AbortError'
      ? 'Abgebrochen nach ' + done + ' von ' + todo.length + ' (bereits Analysiertes bleibt gespeichert).'
      : 'Fehler bei der KI-Analyse: ' + err.message;
  } finally {
    activeAbort = null;
    checkWebsitesBtn.disabled = false;
    auditBtn.classList.remove('running');
    auditLimit.disabled = false;
    auditAllBtn.disabled = false;
    renderPage();
  }
});

async function loadResults({ forceShow = false } = {}) {
  const res = await fetch('/leads.json');
  if (!res.ok) return;
  allLeads = await res.json();
  websiteChecks.clear();
  sortKey = 'prio';
  sortDir = -1;
  updateSortArrows();
  selectedKeys.clear();
  checkStatus.textContent = '';
  document.getElementById('statTotal').textContent = allLeads.length;
  document.getElementById('statNoSite').textContent = allLeads.filter(l => l.status !== 'Hat Website').length;
  document.getElementById('statSite').textContent = allLeads.filter(l => l.status === 'Hat Website').length;
  filterInput.value = '';
  kiFilter.value = '';
  typFilter.value = '';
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
    auditNewLeads: fd.get('auditNew') === 'on',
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
        res.end(JSON.stringify(enrichRows(rows)));
      })
      .catch((err) => {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(`Fehler beim Lesen von ${path.basename(latest)}: ${err.message}`);
      });
    return;
  }

  // Aktueller Stand als frisch gebaute Excel: Prio-Score, KI-Analysen und
  // Anruf-Status sind darin enthalten, auch wenn sie erst NACH dem Lauf
  // (Web-UI) dazugekommen sind. /download liefert dagegen die Rohdatei.
  if (req.method === "GET" && parsed.pathname === "/download-full") {
    const latest = getLatestOutputFile();
    if (!latest) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Noch keine Datei vorhanden - erst einen Lauf starten.");
      return;
    }
    readLeadsFromExcel(latest)
      .then((rows) => exportRowsToBuffer(enrichRows(rows)))
      .then((buf) => {
        const name = path.basename(latest, path.extname(latest)) + "_aktuell.xlsx";
        res.writeHead(200, {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${name}"`,
        });
        res.end(Buffer.from(buf));
      })
      .catch((err) => {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(`Fehler beim Erzeugen der Excel: ${err.message}`);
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
          auditNewLeads: !!payload.auditNewLeads,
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

  if (req.method === "POST" && parsed.pathname === "/call-status") {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        const payload = JSON.parse(body);
        const saved = callStore.setCall(payload.key, { status: payload.status, notiz: payload.notiz });
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify(saved));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(err.message);
      }
    });
    return;
  }

  // KI-Website-Analyse (Playwright + Claude) für die übermittelten Leads.
  // Streamt NDJSON: pro fertiger Website {website, audit, prio, prioGruende, cached}.
  if (req.method === "POST" && parsed.pathname === "/audit-websites") {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", async () => {
      res.writeHead(200, {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Transfer-Encoding": "chunked",
      });

      if (isAuditing) {
        res.write(JSON.stringify({ error: "Es läuft bereits eine KI-Analyse. Bitte warten, bis sie fertig ist." }) + "\n");
        res.end();
        return;
      }
      isAuditing = true;
      // Browser-Tab zu / "Abbrechen": nach der laufenden Website nicht weitermachen.
      let aborted = false;
      res.on("close", () => { aborted = true; });

      try {
        const payload = JSON.parse(body);
        const rows = Array.isArray(payload.leads) ? payload.leads : [];
        const byWebsite = new Map();
        for (const r of rows) {
          if (r && auditDomain(r.website) && !byWebsite.has(r.website)) byWebsite.set(r.website, r);
        }
        const leads = Array.from(byWebsite.values())
          .slice(0, config.maxAuditsPerRequest)
          .map((r) => ({ website: r.website, firma: r.firma, branche: r.branchen, stadt: r.stadt }));

        await auditLeads(leads, (result) => {
          const row = byWebsite.get(result.website) || {};
          const { score, gruende } = computeScore(row, result.audit);
          res.write(
            JSON.stringify({
              website: result.website,
              audit: result.audit,
              cached: result.cached,
              prio: score,
              prioGruende: gruende,
            }) + "\n"
          );
        }, { shouldStop: () => aborted });
      } catch (err) {
        res.write(JSON.stringify({ error: err.message }) + "\n");
      } finally {
        isAuditing = false;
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

        let aborted = false;
        res.on("close", () => { aborted = true; });
        await checkWebsites(urls, (result) => {
          if (!aborted) res.write(JSON.stringify(result) + "\n");
        }, 5, () => aborted);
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
