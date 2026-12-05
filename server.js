'use strict';

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { Pool } = require('pg');

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL fehlt.');
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : false,
  max: 5
});

async function migrate() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS anmeldungen (
      id          SERIAL PRIMARY KEY,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      name        TEXT NOT NULL,
      email       TEXT NOT NULL,
      personen    INTEGER NOT NULL CHECK (personen BETWEEN 1 AND 10),
      burger_fleisch INTEGER NOT NULL DEFAULT 0 CHECK (burger_fleisch >= 0),
      burger_vegi    INTEGER NOT NULL DEFAULT 0 CHECK (burger_vegi >= 0),
      turnier     BOOLEAN NOT NULL DEFAULT false,
      bemerkung   TEXT
    );
  `);
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '10kb' }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});

app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

app.get('/healthz', (req, res) => res.send('ok'));

// --- Einfaches Rate-Limit pro IP (10 Anmeldungen / 10 Minuten) ---
const hits = new Map();
function rateLimit(req, res, next) {
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const list = (hits.get(req.ip) || []).filter((t) => now - t < windowMs);
  if (list.length >= 10) {
    return res.status(429).json({ ok: false, error: 'Zu viele Anmeldungen. Bitte später nochmals versuchen.' });
  }
  list.push(now);
  hits.set(req.ip, list);
  next();
}

function toInt(v) {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : NaN;
}

app.post('/api/anmeldung', rateLimit, async (req, res) => {
  const b = req.body || {};

  // Honeypot gegen Bots
  if (b.website) return res.json({ ok: true });

  const name = String(b.name || '').trim().slice(0, 120);
  const email = String(b.email || '').trim().toLowerCase().slice(0, 200);
  const personen = toInt(b.personen);
  const fleisch = toInt(b.burger_fleisch);
  const vegi = toInt(b.burger_vegi);
  const turnier = b.turnier === true || b.turnier === 'ja';
  const bemerkung = String(b.bemerkung || '').trim().slice(0, 500) || null;

  const errors = [];
  if (name.length < 2) errors.push('Bitte gib deinen Namen an.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('Bitte gib eine gültige E-Mail an.');
  if (!(personen >= 1 && personen <= 10)) errors.push('Anzahl Personen: 1 bis 10.');
  if (!(fleisch >= 0) || !(vegi >= 0)) errors.push('Burger-Anzahl ist ungültig.');
  if (personen >= 1 && fleisch + vegi !== personen) {
    errors.push('Fleisch- und Vegi-Burger zusammen müssen der Anzahl Personen entsprechen.');
  }
  if (errors.length) return res.status(400).json({ ok: false, error: errors.join(' ') });

  try {
    await pool.query(
      `INSERT INTO anmeldungen (name, email, personen, burger_fleisch, burger_vegi, turnier, bemerkung)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [name, email, personen, fleisch, vegi, turnier, bemerkung]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error('Insert fehlgeschlagen:', err.message);
    res.status(500).json({ ok: false, error: 'Speichern fehlgeschlagen. Bitte nochmals versuchen.' });
  }
});

// --- Admin (HTTP Basic Auth, Benutzer beliebig, Passwort = ADMIN_PASSWORD) ---
function requireAdmin(req, res, next) {
  if (!ADMIN_PASSWORD) return res.status(503).send('ADMIN_PASSWORD ist nicht gesetzt.');
  const header = req.headers.authorization || '';
  const [scheme, encoded] = header.split(' ');
  if (scheme === 'Basic' && encoded) {
    const decoded = Buffer.from(encoded, 'base64').toString('utf8');
    const pass = decoded.slice(decoded.indexOf(':') + 1);
    const a = Buffer.from(pass);
    const bb = Buffer.from(ADMIN_PASSWORD);
    if (a.length === bb.length && crypto.timingSafeEqual(a, bb)) return next();
  }
  res.setHeader('WWW-Authenticate', 'Basic realm="BoFa Admin", charset="UTF-8"');
  res.status(401).send('Login erforderlich.');
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

app.get('/admin', requireAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM anmeldungen ORDER BY created_at DESC');
    const sum = rows.reduce(
      (acc, r) => ({
        anmeldungen: acc.anmeldungen + 1,
        personen: acc.personen + r.personen,
        fleisch: acc.fleisch + r.burger_fleisch,
        vegi: acc.vegi + r.burger_vegi,
        turnier: acc.turnier + (r.turnier ? r.personen : 0)
      }),
      { anmeldungen: 0, personen: 0, fleisch: 0, vegi: 0, turnier: 0 }
    );
    const fmt = new Intl.DateTimeFormat('de-CH', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Zurich' });
    const trs = rows
      .map(
        (r) => `<tr>
          <td>${esc(fmt.format(r.created_at))}</td>
          <td>${esc(r.name)}</td>
          <td><a href="mailto:${esc(r.email)}">${esc(r.email)}</a></td>
          <td class="n">${r.personen}</td>
          <td class="n">${r.burger_fleisch}</td>
          <td class="n">${r.burger_vegi}</td>
          <td>${r.turnier ? 'Ja' : 'Nein'}</td>
          <td>${esc(r.bemerkung)}</td>
        </tr>`
      )
      .join('');
    res.setHeader('Cache-Control', 'no-store');
    res.send(`<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>BoFa Admin – Anmeldungen</title>
<link rel="stylesheet" href="/style.css">
</head><body class="admin">
<main class="wrap">
  <div class="topbar"><span>BoFa — Admin</span><span>Anmeldungen</span><a href="/admin/export.csv">CSV-Export</a></div>
  <h1 class="admin-h">Anmeldungen</h1>
  <div class="stats">
    <div><span class="lbl">Anmeldungen</span><b>${sum.anmeldungen}</b></div>
    <div><span class="lbl">Personen</span><b>${sum.personen}</b></div>
    <div><span class="lbl">Fleisch</span><b>${sum.fleisch}</b></div>
    <div><span class="lbl">Vegi</span><b>${sum.vegi}</b></div>
    <div><span class="lbl">Turnier (Pers.)</span><b>${sum.turnier}</b></div>
  </div>
  <div class="table-box"><table>
    <thead><tr><th>Datum</th><th>Name</th><th>E-Mail</th><th>Pers.</th><th>Fleisch</th><th>Vegi</th><th>Turnier</th><th>Bemerkung</th></tr></thead>
    <tbody>${trs || '<tr><td colspan="8">Noch keine Anmeldungen.</td></tr>'}</tbody>
  </table></div>
</main></body></html>`);
  } catch (err) {
    console.error(err);
    res.status(500).send('Fehler beim Laden.');
  }
});

app.get('/admin/export.csv', requireAdmin, async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM anmeldungen ORDER BY created_at ASC');
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = "'" + s; // CSV-Injection verhindern
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const head = ['Zeitpunkt', 'Name', 'E-Mail', 'Personen', 'Burger Fleisch', 'Burger Vegi', 'Turnier', 'Bemerkung'];
  const lines = rows.map((r) =>
    [r.created_at.toISOString(), r.name, r.email, r.personen, r.burger_fleisch, r.burger_vegi, r.turnier ? 'Ja' : 'Nein', r.bemerkung]
      .map(cell)
      .join(';')
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="bofa-anmeldungen.csv"');
  res.send('﻿' + [head.map(cell).join(';'), ...lines].join('\r\n'));
});

migrate()
  .then(() => app.listen(PORT, () => console.log(`BoFa läuft auf Port ${PORT}`)))
  .catch((err) => {
    console.error('Migration fehlgeschlagen:', err);
    process.exit(1);
  });
