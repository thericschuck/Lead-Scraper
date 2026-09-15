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
const { toRow } = require("./src/exportExcel");

const PORT = process.env.PORT || 3000;

let isRunning = false;
let lastLeads = []; // Ergebnis des letzten (nicht-Dry-Run) Laufs, für GET /leads.json

const BRAND_DIR = path.join(__dirname, "public", "brand");

function splitList(text) {
  return String(text || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function renderForm() {
  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Lead-Scraper · Schuck Webdesign</title>
<link rel="icon" href="/brand/icon.png" type="image/png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Fraunces:ital,wght@0,400;0,600;0,900;1,400&display=swap" rel="stylesheet">
<style>
  :root {
    color-scheme: dark;
    --bg: #080808;
    --panel: rgba(255,255,255,0.03);
    --panel-border: rgba(255,255,255,0.08);
    --text: #F5F5F0;
    --text-muted: #8a8a8a;
    --text-faint: #555;
    --accent: #7F77DD;
    --accent-soft: rgba(127,119,221,0.14);
    --radius: 14px;
  }
  * { box-sizing: border-box; }
  body {
    font-family: 'DM Sans', system-ui, -apple-system, sans-serif;
    max-width: 900px;
    margin: 0 auto;
    padding: 56px 20px 80px;
    background: var(--bg);
    color: var(--text);
    line-height: 1.5;
  }
  body::before {
    content: '';
    position: fixed;
    top: -20%; left: 50%;
    width: 900px; height: 500px;
    transform: translateX(-50%);
    background: radial-gradient(closest-side, rgba(127,119,221,0.14), transparent 70%);
    pointer-events: none;
    z-index: -1;
  }

  header.hero { text-align: center; margin-bottom: 40px; }
  header.hero img { height: 46px; width: auto; margin-bottom: 22px; }
  .eyebrow {
    font-size: 11px; text-transform: uppercase; letter-spacing: 0.14em;
    color: var(--accent); font-weight: 600; margin: 0 0 10px;
  }
  h1 {
    font-family: 'Fraunces', serif; font-weight: 600; font-style: italic;
    font-size: clamp(1.7rem, 4vw, 2.3rem); margin: 0 0 10px; letter-spacing: -0.01em;
  }
  header.hero p.sub { color: var(--text-muted); margin: 0; font-size: 0.95rem; }

  .card {
    background: var(--panel);
    border: 1px solid var(--panel-border);
    border-radius: var(--radius);
    padding: 28px;
    margin-bottom: 24px;
    backdrop-filter: blur(20px);
  }
  .card h2 {
    font-family: 'Fraunces', serif; font-weight: 600; font-size: 1.05rem;
    margin: 0 0 18px; display: flex; align-items: center; gap: 8px;
  }

  label.field-label {
    display: block; font-size: 0.82rem; font-weight: 600; color: var(--text);
    margin-top: 20px; margin-bottom: 8px;
  }
  label.field-label:first-of-type { margin-top: 0; }
  .field-hint { font-weight: 400; color: var(--text-faint); font-size: 0.78rem; }

  textarea, input[type=number] {
    width: 100%; padding: 11px 13px; border-radius: 10px;
    border: 1px solid var(--panel-border); background: rgba(255,255,255,0.02);
    color: var(--text); font-family: inherit; font-size: 0.92rem;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  textarea { min-height: 76px; resize: vertical; }
  textarea:focus, input:focus {
    outline: none; border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--accent-soft);
  }

  .row-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
  @media (max-width: 620px) { .row-2 { grid-template-columns: 1fr; } }

  .toggle-row {
    display: flex; align-items: center; justify-content: space-between;
    gap: 16px; padding: 14px 0; border-top: 1px solid var(--panel-border);
  }
  .toggle-row:first-of-type { border-top: none; margin-top: 22px; }
  .toggle-row .toggle-text strong { display: block; font-size: 0.88rem; font-weight: 600; }
  .toggle-row .toggle-text span { font-size: 0.78rem; color: var(--text-faint); }

  .switch { position: relative; width: 42px; height: 24px; flex-shrink: 0; }
  .switch input { opacity: 0; width: 0; height: 0; position: absolute; }
  .switch .track {
    position: absolute; inset: 0; background: rgba(255,255,255,0.1);
    border-radius: 999px; transition: background 0.2s ease; cursor: pointer;
  }
  .switch .track::after {
    content: ''; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px;
    background: var(--text); border-radius: 50%; transition: transform 0.2s ease;
  }
  .switch input:checked + .track { background: var(--accent); }
  .switch input:checked + .track::after { transform: translateX(18px); background: #fff; }

  button.primary {
    margin-top: 26px; width: 100%; padding: 14px 24px; border: none; border-radius: 10px;
    background: var(--text); color: var(--bg); font-weight: 700; cursor: pointer;
    font-size: 0.95rem; font-family: inherit; transition: background 0.15s ease, transform 0.1s ease;
  }
  button.primary:hover:not(:disabled) { background: #fff; }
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
    white-space: pre-wrap; background: #000; color: #7F77DD; padding: 16px;
    border-radius: 10px; max-height: 420px; overflow-y: auto;
    font-family: "SFMono-Regular", Consolas, monospace; font-size: 0.8rem;
    border: 1px solid var(--panel-border);
  }

  #resultsCard { display: none; }
  .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 22px; }
  @media (max-width: 620px) { .stats { grid-template-columns: 1fr; } }
  .stat {
    background: rgba(255,255,255,0.02); border: 1px solid var(--panel-border);
    border-radius: 10px; padding: 16px;
  }
  .stat .n { font-family: 'Fraunces', serif; font-size: 1.7rem; font-weight: 600; }
  .stat .l { font-size: 0.76rem; color: var(--text-faint); text-transform: uppercase; letter-spacing: 0.06em; margin-top: 2px; }

  .results-toolbar { display: flex; gap: 12px; align-items: center; margin-bottom: 16px; flex-wrap: wrap; }
  #filterInput { flex: 1; min-width: 180px; }
  a.btn-outline {
    display: inline-flex; align-items: center; gap: 6px; padding: 10px 18px;
    border-radius: 10px; border: 1px solid var(--panel-border); color: var(--text);
    text-decoration: none; font-size: 0.85rem; font-weight: 600; white-space: nowrap;
    transition: border-color 0.15s ease, color 0.15s ease;
  }
  a.btn-outline:hover { border-color: var(--accent); color: var(--accent); }

  .table-wrap { overflow-x: auto; border: 1px solid var(--panel-border); border-radius: 10px; }
  table { width: 100%; border-collapse: collapse; font-size: 0.84rem; }
  thead th {
    text-align: left; padding: 11px 14px; background: rgba(255,255,255,0.03);
    color: var(--text-muted); font-size: 0.72rem; text-transform: uppercase;
    letter-spacing: 0.05em; font-weight: 600; position: sticky; top: 0;
    border-bottom: 1px solid var(--panel-border);
  }
  tbody td { padding: 11px 14px; border-bottom: 1px solid rgba(255,255,255,0.04); vertical-align: top; }
  tbody tr:last-child td { border-bottom: none; }
  tbody tr:hover { background: rgba(255,255,255,0.02); }
  tbody tr.prio td:first-child { box-shadow: inset 3px 0 0 var(--accent); }
  td.website a { color: var(--text-muted); text-decoration: none; }
  td.website a:hover { color: var(--accent); }
  .badge {
    display: inline-block; padding: 3px 9px; border-radius: 999px; font-size: 0.7rem; font-weight: 600;
  }
  .badge.no-site { background: var(--accent-soft); color: var(--accent); }
  .badge.has-site { background: rgba(255,255,255,0.06); color: var(--text-faint); }
  .empty-note { color: var(--text-faint); font-size: 0.88rem; padding: 8px 2px 0; }

  footer.page-footer {
    text-align: center; margin-top: 48px; color: var(--text-faint); font-size: 0.78rem;
  }
</style>
</head>
<body>

<header class="hero">
  <img src="/brand/logo.png" alt="Schuck Webdesign">
  <p class="eyebrow">Internes Tool</p>
  <h1>Lead-Scraper</h1>
  <p class="sub">Zielgruppen, Orte und Umkreis eintragen — Ergebnis erscheint direkt hier und als Excel-Download.</p>
</header>

<form id="scrapeForm">
  <div class="card">
    <h2>🎯 Suchparameter</h2>

    <label class="field-label">Zielgruppen / Branchen <span class="field-hint">(kommagetrennt)</span></label>
    <textarea name="branchen">${config.branchen.join(", ")}</textarea>

    <label class="field-label">Orte <span class="field-hint">(kommagetrennt)</span></label>
    <textarea name="staedte">${config.staedte.join(", ")}</textarea>

    <div class="row-2">
      <div>
        <label class="field-label">Umkreis pro Ort <span class="field-hint">(km)</span></label>
        <input type="number" name="radiusKm" value="${config.defaultRadiusKm}" min="1" max="50">
      </div>
    </div>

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
          <th>Rating</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody id="leadsBody"></tbody>
    </table>
  </div>
  <p class="empty-note" id="emptyNote" style="display:none;">Keine neuen Leads in diesem Lauf — entweder schon bekannt oder keine Treffer.</p>
</div>

<footer class="page-footer">Schuck Webdesign — Lead-Scraper (lokal, keine Daten verlassen diesen Rechner außer via Google Places API)</footer>

<script>
const form = document.getElementById('scrapeForm');
const logCard = document.getElementById('logCard');
const logEl = document.getElementById('log');
const statusPill = document.getElementById('statusPill');
const startBtn = document.getElementById('startBtn');
const resultsCard = document.getElementById('resultsCard');
const leadsBody = document.getElementById('leadsBody');
const filterInput = document.getElementById('filterInput');
const emptyNote = document.getElementById('emptyNote');

let allLeads = [];

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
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
      '<td>' + (l.rating ? l.rating + ' ★ (' + l.ratingCount + ')' : '–') + '</td>' +
      '<td>' + (noSite ? '<span class="badge no-site">Ohne Website</span>' : '<span class="badge has-site">Hat Website</span>') + '</td>' +
      '</tr>';
  }).join('');
  emptyNote.style.display = leads.length ? 'none' : 'block';
}

filterInput.addEventListener('input', () => {
  const q = filterInput.value.trim().toLowerCase();
  const filtered = !q ? allLeads : allLeads.filter((l) =>
    (l.firma + ' ' + l.stadt + ' ' + l.branchen).toLowerCase().includes(q)
  );
  renderLeads(filtered);
});

async function loadResults() {
  const res = await fetch('/leads.json');
  if (!res.ok) return;
  allLeads = await res.json();
  document.getElementById('statTotal').textContent = allLeads.length;
  document.getElementById('statNoSite').textContent = allLeads.filter(l => l.status === 'KEINE Website').length;
  document.getElementById('statSite').textContent = allLeads.filter(l => l.status !== 'KEINE Website').length;
  filterInput.value = '';
  renderLeads(allLeads);
  resultsCard.style.display = 'block';
}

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
      await loadResults();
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
    res.end(renderForm());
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

  if (req.method === "GET" && parsed.pathname === "/leads.json") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(lastLeads.map(toRow)));
    return;
  }

  if (req.method === "GET" && parsed.pathname === "/download") {
    const filePath = path.join(config.outputDir, config.outputFile);
    if (!fs.existsSync(filePath)) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Noch keine Datei vorhanden - erst einen Lauf starten.");
      return;
    }
    res.writeHead(200, {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${config.outputFile}"`,
    });
    fs.createReadStream(filePath).pipe(res);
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
        };

        const result = await runScrape(settings, {
          log: (msg) => res.write(msg + "\n"),
        });

        if (result && !result.dryRun) {
          lastLeads = result.leads || [];
        }
      } catch (err) {
        res.write(`\n❌ Fehler: ${err.message}\n`);
      } finally {
        isRunning = false;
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
