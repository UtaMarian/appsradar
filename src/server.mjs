// Interfață web locală: istoricul rulărilor, anunțuri urmărite și vizionări.
// Pornire: npm run web  (sau dublu-click pe interfata.cmd) -> http://localhost:5178
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const RUNS = path.join(DATA, 'runs');
const WEB = path.join(ROOT, 'src', 'web');
const WATCH = path.join(DATA, 'watchlist.json');
const IGNORED = path.join(DATA, 'ignorate.txt');
// Sub IIS (ASP.NET Core Module) portul intern vine în ASPNETCORE_PORT; IIS ascultă pe 5178 și trimite cererile aici.
const BEHIND_IIS = !!(process.env.ASPNETCORE_PORT || process.env.HTTP_PLATFORM_PORT);
const PORT = Number(process.env.ASPNETCORE_PORT || process.env.HTTP_PLATFORM_PORT || process.env.PORT) || 5178;
fs.mkdirSync(RUNS, { recursive: true });

const readJson = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return def; } };
const writeJson = (f, v) => {
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(v, null, 1));
  fs.renameSync(tmp, f);
};

const readIgnored = () => new Set((fs.existsSync(IGNORED) ? fs.readFileSync(IGNORED, 'utf8') : '')
  .split(/\r?\n/).map(s => s.split('#')[0].trim()).filter(Boolean)); // "id  # comentariu"

const PRICES = path.join(DATA, 'prices.json');
/** watchlist + istoricul de preț (scris de radar în prices.json) */
function watchWithTracking() {
  const watch = readJson(WATCH, {});
  const prices = readJson(PRICES, {});
  for (const [id, w] of Object.entries(watch)) if (prices[id]) w.tracking = prices[id];
  return watch;
}

let checking = false;

function listRuns() {
  return fs.readdirSync(RUNS).filter(f => f.endsWith('.json')).sort().reverse().map(f => {
    const r = readJson(path.join(RUNS, f), null);
    if (!r) return null;
    return {
      id: r.id, startedAt: r.startedAt, dryRun: r.dryRun, ignoreHistory: r.ignoreHistory,
      count: r.results.length, fresh: r.stats?.fresh ?? r.results.length, errors: r.stats?.errors?.length ?? 0,
      alert: !!r.alert, changes: r.changes?.length ?? 0,
    };
  }).filter(Boolean);
}

// ---------- rulare din interfață ----------
const job = { running: false, log: '', startedAt: null, exitCode: null, mode: null };
function startRun(mode) {
  if (job.running) return false;
  const args = [path.join(ROOT, 'src', 'radar.mjs')];
  if (mode === 'dry') args.push('--dry-run');
  if (mode === 'startup') args.push('--alert'); // la pornirea PC-ului: email doar dacă e ceva nou
  Object.assign(job, { running: true, log: '', startedAt: new Date().toISOString(), exitCode: null, mode });
  const p = spawn(process.execPath, args, { cwd: ROOT });
  const add = d => { job.log = (job.log + d.toString()).slice(-20000); };
  p.stdout.on('data', add);
  p.stderr.on('data', add);
  p.on('close', code => { job.running = false; job.exitCode = code; });
  p.on('error', e => { add(`\n${e.message}\n`); job.running = false; job.exitCode = -1; });
  return true;
}

// ---------- calendar (.ics) ----------
const icsEsc = s => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function toIcs(watch) {
  const pad = n => String(n).padStart(2, '0');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//apps-radar//vizionari//RO', 'CALSCALE:GREGORIAN'];
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  for (const w of Object.values(watch)) {
    const v = w.viewing || {};
    if (!v.date) continue;
    const [y, mo, d] = v.date.split('-').map(Number);
    const [hh, mm] = (v.time || '18:00').split(':').map(Number);
    const start = new Date(y, mo - 1, d, hh, mm);
    const end = new Date(start.getTime() + (Number(v.durationMin) || 60) * 60e3);
    const f = t => `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}T${pad(t.getHours())}${pad(t.getMinutes())}00`;
    const l = w.listing || {};
    const desc = [
      l.price ? `${l.price} € · ${l.area} m²` : '', l.url,
      v.contactName || v.phone ? `Contact: ${[v.contactName, v.phone].filter(Boolean).join(' ')}` : '',
      w.notes,
    ].filter(Boolean).join('\n');
    lines.push('BEGIN:VEVENT', `UID:${icsEsc(w.id)}@apps-radar`, `DTSTAMP:${stamp}`,
      `DTSTART:${f(start)}`, `DTEND:${f(end)}`,
      `SUMMARY:${icsEsc(`Vizionare: ${l.title || w.id}`)}`,
      `LOCATION:${icsEsc(v.address || l.zone || '')}`,
      `DESCRIPTION:${icsEsc(desc)}`,
      ...(l.url ? [`URL:${l.url}`] : []),
      'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const send = (res, code, body, type = 'application/json; charset=utf-8', extra = {}) => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const readBody = req => new Promise((ok, fail) => {
  let s = '';
  req.on('data', d => { s += d; if (s.length > 2e6) req.destroy(); });
  req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { fail(e); } });
  req.on('error', fail);
});

async function api(req, res, parts) {
  const [, , what, id] = parts; // ['', 'api', what, id]
  const m = req.method;

  if (what === 'runs' && !id && m === 'GET') return send(res, 200, listRuns());
  if (what === 'runs' && id && m === 'GET') {
    if (!/^[\w-]+$/.test(id)) return send(res, 400, { error: 'id invalid' });
    const r = readJson(path.join(RUNS, `${id}.json`), null);
    return r ? send(res, 200, r) : send(res, 404, { error: 'rulare inexistentă' });
  }

  if (what === 'last-check' && m === 'GET') return send(res, 200, readJson(path.join(DATA, 'last-check.json'), {}));

  // verifică acum prețul (unui anunț sau al tuturor anunțurilor urmărite)
  if (what === 'watch-check' && m === 'POST') {
    if (checking) return send(res, 409, { error: 'o verificare e deja în curs' });
    const { id: onlyId } = await readBody(req);
    checking = true;
    try {
      const { checkWatched } = await import('./watch.mjs');
      const { setRequestDelay } = await import('./util.mjs');
      const cfg = readJson(path.join(ROOT, 'config.json'), {});
      setRequestDelay(cfg.requestDelayMs ?? 1200);
      const changes = await checkWatched({ dataDir: DATA, cfg, force: true, onlyId, log: () => {} });
      return send(res, 200, { changes, watch: watchWithTracking() });
    } finally { checking = false; }
  }

  if (what === 'watch') {
    const watch = readJson(WATCH, {});
    if (m === 'GET' && !id) return send(res, 200, watchWithTracking());
    const key = id && decodeURIComponent(id);
    if (m === 'PUT' && key) {
      const body = await readBody(req);
      delete body.tracking; // vine din prices.json, nu se salvează în watchlist
      const prev = watch[key];
      const now = new Date().toISOString();
      watch[key] = {
        ...prev, ...body, id: key,
        listing: body.listing || prev?.listing || {},
        status: body.status || prev?.status || 'nou',
        addedAt: prev?.addedAt || now, updatedAt: now,
      };
      writeJson(WATCH, watch);
      return send(res, 200, { ...watch[key], tracking: readJson(PRICES, {})[key] });
    }
    if (m === 'DELETE' && key) {
      delete watch[key];
      writeJson(WATCH, watch);
      return send(res, 200, { ok: true });
    }
  }

  if (what === 'ignored') {
    const set = readIgnored();
    if (m === 'GET') return send(res, 200, [...set]);
    if (m === 'POST') {
      const { id: lid, title } = await readBody(req);
      if (!lid || /[\r\n]/.test(lid)) return send(res, 400, { error: 'id invalid' });
      if (!set.has(lid)) fs.appendFileSync(IGNORED, `${lid}${title ? `   # ${String(title).replace(/[\r\n]/g, ' ').slice(0, 80)}` : ''}\n`);
      return send(res, 200, { ok: true });
    }
    if (m === 'DELETE' && id) {
      const key = decodeURIComponent(id);
      const kept = (fs.existsSync(IGNORED) ? fs.readFileSync(IGNORED, 'utf8') : '').split(/\r?\n/)
        .filter(line => line.split('#')[0].trim() !== key);
      fs.writeFileSync(IGNORED, kept.join('\n'));
      return send(res, 200, { ok: true });
    }
  }

  if (what === 'run') {
    if (m === 'GET') return send(res, 200, job);
    if (m === 'POST') {
      const { mode } = await readBody(req);
      return startRun(mode === 'dry' ? 'dry' : 'full') ? send(res, 202, job) : send(res, 409, { error: 'o rulare e deja în curs' });
    }
  }

  if (what === 'calendar.ics' && m === 'GET') {
    return send(res, 200, toIcs(readJson(WATCH, {})), 'text/calendar; charset=utf-8',
      { 'Content-Disposition': 'attachment; filename="vizionari.ics"' });
  }

  return send(res, 404, { error: 'necunoscut' });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    // protecție simplă: doar paginile de pe acest calculator pot modifica date (nu alte site-uri deschise în browser)
    if (req.method !== 'GET' && req.headers.origin) {
      const o = new URL(req.headers.origin);
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(o.hostname);
      if (!local && o.host !== req.headers.host) return send(res, 403, { error: 'origine nepermisă' });
    }
    const parts = url.pathname.split('/');
    if (parts[1] === 'api') return await api(req, res, parts);

    const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const file = path.resolve(WEB, rel);
    if (!file.startsWith(WEB + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return send(res, 200, fs.readFileSync(path.join(WEB, 'index.html')), MIME['.html']); // rutare pe client
    }
    return send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream');
  } catch (e) {
    send(res, 500, { error: e.message });
  }
});

const url = `http://localhost:${BEHIND_IIS ? 5178 : PORT}`;
const openBrowser = () => exec(process.platform === 'win32' ? `start "" "${url}"` : `xdg-open "${url}"`);

// dacă interfața rulează deja (pornită de IIS sau la logare), doar deschidem browserul
server.on('error', e => {
  if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e;
  console.log(`Interfața rulează deja: ${url}`);
  if (process.argv.includes('--open')) openBrowser();
  setTimeout(() => process.exit(0), 500);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(BEHIND_IIS ? `Pornit sub IIS (port intern ${PORT}), interfața: ${url}` : `Interfața radarului: ${url}  (Ctrl+C pentru oprire)`);
  if (process.argv.includes('--open')) openBrowser();
  // --run-on-start: o rulare a radarului imediat după pornire (folosit de programarea de la logare)
  if (process.argv.includes('--run-on-start')) setTimeout(() => startRun('startup'), 10e3);
});
