import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setRequestDelay } from './util.mjs';
import { fetchStoria } from './sources/storia.mjs';
import { fetchOlx } from './sources/olx.mjs';
import { fetchImoradar } from './sources/imoradar24.mjs';
import { fetchHomezz } from './sources/homezz.mjs';
import { fetchAnuntul } from './sources/anuntul.mjs';
import { fetchRomimo } from './sources/romimo.mjs';
import { compileRules, evaluate } from './filter.mjs';
import { dedupe, score, signature } from './rank.mjs';
import { renderHtml } from './report.mjs';
import { sendEmail, testEmail, renderEmail } from './email.mjs';
import { checkWatched } from './watch.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const OUT = path.join(ROOT, 'rezultate');
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry-run');          // nu marchează anunțurile ca "arătate" și nu trimite email
const NO_EMAIL = args.has('--no-email');
// --alert: rulare deasă (ex. la 30 min); trimite email doar când există ceva nou, nu deschide browserul
const ALERT = args.has('--alert');

const readJson = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return def; } };
const writeJson = (f, v) => fs.writeFileSync(f, JSON.stringify(v, null, 1));

const logFile = path.join(OUT, 'radar.log');
const log = (...a) => {
  const line = `[${new Date().toLocaleString('ro-RO')}] ${a.join(' ')}`;
  console.log(line);
  fs.appendFileSync(logFile, line + '\n');
};

const cfg = readJson(path.join(ROOT, 'config.json'), null);
if (!cfg) { console.error('config.json lipsește sau nu e JSON valid.'); process.exit(1); }
const mail = readJson(path.join(ROOT, 'email.json'), null);
const mailReady = mail?.user && mail?.password && !String(mail.password).includes('PUNE');

if (args.has('--test-email')) {
  if (!mailReady) { console.error('Completează email.json (vezi README.md).'); process.exit(1); }
  try {
    await testEmail(mail);
    console.log(`Email de test trimis către ${mail.to || mail.user}.`);
  } catch (e) {
    console.error(`Nu am putut trimite: ${e.message}`);
    if (/535|auth|Username and Password/i.test(e.message)) console.error('Verifică parola de aplicație (nu parola normală a contului) — vezi README.md.');
    process.exit(1);
  }
  process.exit(0);
}

// o singură rulare odată (programarea deasă + butonul din interfață se pot suprapune)
const lockPath = path.join(DATA, 'radar.lock');
try {
  const age = Date.now() - fs.statSync(lockPath).mtimeMs;
  if (age < 25 * 60e3) { log('O altă rulare e deja în curs — o sar pe aceasta.'); process.exit(0); }
} catch { /* nu există lock */ }
fs.writeFileSync(lockPath, String(process.pid));
process.on('exit', () => { try { fs.unlinkSync(lockPath); } catch { /* deja șters */ } });

setRequestDelay(cfg.requestDelayMs ?? 1200);
const rules = compileRules(cfg);

// stare: anunțuri arătate deja + cache cu detalii Storia/Homezz + ultima rulare reușită pe sursă
const statePath = path.join(DATA, 'state.json');
const state = readJson(statePath, { shown: {}, signatures: {}, detailCache: {} });
state.sourceOk ||= {};
const ignored = new Set(
  (fs.existsSync(path.join(DATA, 'ignorate.txt')) ? fs.readFileSync(path.join(DATA, 'ignorate.txt'), 'utf8') : '')
    .split(/\r?\n/).map(s => s.split('#')[0].trim()).filter(Boolean), // "id  # comentariu"
);

const stats = { perSource: {}, rejected: {}, errors: [], passed: 0, unique: 0, alreadyShown: 0, fresh: 0 };
const sources = [
  ['storia', 'Storia', fetchStoria],
  ['olx', 'OLX', fetchOlx],
  ['imoradar24', 'Imoradar24', fetchImoradar],
  ['homezz', 'Homezz', fetchHomezz],
  ['anuntul', 'Anuntul.ro', fetchAnuntul],
  ['romimo', 'Romimo', fetchRomimo],
].filter(([k]) => cfg.sources[k]);

const startedAt = Date.now();
log(`— Pornesc radarul${ALERT ? ' (alertă)' : ''}${DRY ? ' (test)' : ''} —`);
const all = [];
const okSources = [];
for (const [key, name, fn] of sources) {
  try {
    // since: ultima rulare reușită, minus o marjă (doar sursele fără filtre în URL o folosesc)
    const since = !DRY && state.sourceOk[key] ? state.sourceOk[key] - 2 * 3600e3 : null;
    const items = await fn(cfg, state.detailCache, log, { since });
    stats.perSource[name] = items.length;
    all.push(...items);
    okSources.push(key); // se salvează la final, doar dacă rezultatele au fost livrate
  } catch (e) {
    stats.perSource[name] = 0;
    stats.errors.push(`${name}: ${e.message}`);
    log(`EROARE ${name}: ${e.message}`);
  }
}

const passed = [];
const journal = []; // de ce a fost păstrat / exclus fiecare anunț -> data/ultima-rulare.tsv
for (const l of all) {
  if (ignored.has(l.id)) { stats.rejected['ignorat manual'] = (stats.rejected['ignorat manual'] || 0) + 1; continue; }
  const r = evaluate(l, rules, cfg);
  journal.push([r.ok ? 'OK' : 'NU', r.ok ? `${l.zone}; ${(l.warnings || []).join(', ')}` : r.reason,
    l.id, l.price, l.area, l.title, l.locationText, l.url].join('\t'));
  if (r.ok) passed.push(l);
  else {
    const key = r.reason.replace(/\d[\d./]*/g, 'N');
    stats.rejected[key] = (stats.rejected[key] || 0) + 1;
  }
}
if (args.has('--debug')) writeJson(path.join(DATA, 'colectate.json'), all);
fs.writeFileSync(path.join(DATA, 'ultima-rulare.tsv'),
  'rezultat\tmotiv\tid\tpret\tmp\ttitlu\tlocatie\turl\n' + journal.sort().join('\n'));
stats.passed = passed.length;

const unique = dedupe(passed);
stats.unique = unique.length;
const median = score(unique, cfg);

const fresh = unique.filter(l => {
  const seen = !args.has('--ignore-history') && (state.shown[l.id] || state.signatures[signature(l)] || (l.alsoOn || []).some(a => state.shown[a.id]));
  if (seen) stats.alreadyShown++;
  return !seen;
});
stats.fresh = fresh.length;
const results = fresh.slice(0, cfg.maxResults);

// anunțurile urmărite: preț schimbat / anunț dispărut (nu la rulările de test, ca să nu „consume” schimbările)
let changes = [];
if (!DRY && cfg.watch?.enabled !== false) {
  try {
    changes = await checkWatched({ dataDir: DATA, all, cfg, log });
  } catch (e) {
    stats.errors.push(`Urmărite: ${e.message}`);
    log(`EROARE urmărite: ${e.message}`);
  }
}

const today = new Date();
const date = today.toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const stamp = today.toISOString().slice(0, 10);
const something = results.length > 0 || changes.length > 0;
log(`Rezultate: ${results.length} afișate · ${stats.fresh} noi · ${stats.unique} unice · ${stats.passed} trecute de filtre · ${all.length} colectate`);

// la alerte fără nimic nou nu scriem rapoarte (ar fi zeci pe zi); interfața arată doar ora ultimei verificări
let htmlPath = null;
if (!ALERT || something) {
  // rulările de test nu suprascriu raportul zilei
  htmlPath = path.join(OUT, DRY ? `${stamp}-test.html` : `${stamp}.html`);
  fs.writeFileSync(htmlPath, renderHtml({ results, stats, date, median, cfg }));
  fs.copyFileSync(htmlPath, path.join(OUT, 'ultimul.html'));
  log(`Raport: ${htmlPath}`);
  fs.writeFileSync(path.join(OUT, 'ultimul-email.html'), renderEmail({ results, changes, date, cfg, stats }));

  // istoricul rulărilor pentru interfața web (data/runs/<timestamp>.json)
  const RUNS = path.join(DATA, 'runs');
  fs.mkdirSync(RUNS, { recursive: true });
  const slim = l => ({ ...l, description: l.description ? String(l.description).slice(0, 1500) : l.description });
  const runId = today.toISOString().slice(0, 19).replace(/:/g, '-');
  writeJson(path.join(RUNS, `${runId}.json`), {
    id: runId,
    startedAt: today.toISOString(),
    dryRun: DRY,
    alert: ALERT,
    ignoreHistory: args.has('--ignore-history'),
    median,
    stats: { ...stats, collected: all.length },
    changes,
    results: results.map(slim),
    more: fresh.slice(cfg.maxResults, cfg.maxResults + 40).map(slim),
  });
}
writeJson(path.join(DATA, 'last-check.json'), {
  at: today.toISOString(), dryRun: DRY, alert: ALERT,
  results: results.length, changes: changes.length, errors: stats.errors,
});

let delivered = true; // fără email configurat, raportul HTML e "livrarea"
const wantEmail = something || (!ALERT && mail?.sendWhenEmpty !== false);
if (mailReady && !DRY && !NO_EMAIL && wantEmail) {
  try {
    await sendEmail(mail, { results, changes, date, cfg, stats, alert: ALERT });
    log(`Email trimis către ${mail.to || mail.user}.`);
  } catch (e) {
    delivered = false;
    log(`EROARE email: ${e.message} — anunțurile rămân nemarcate și vor fi retrimise la următoarea rulare.`);
  }
} else if (!mailReady) {
  log('Email neconfigurat — rezultatele sunt doar în raportul HTML.');
}

if (!DRY && delivered) {
  const now = Date.now();
  for (const l of results) {
    state.shown[l.id] = now;
    for (const a of l.alsoOn || []) state.shown[a.id] = now;
    state.signatures[signature(l)] = now;
  }
  for (const k of okSources) state.sourceOk[k] = startedAt;
}
// curățenie: păstrăm istoricul 60 de zile, cache-ul de detalii 10 zile
const prune = (obj, days, getT = v => v) => {
  for (const [k, v] of Object.entries(obj)) if (Date.now() - getT(v) > days * 86400e3) delete obj[k];
};
prune(state.shown, 60);
prune(state.signatures, 60);
prune(state.detailCache, 10, v => v.fetchedAt);
writeJson(statePath, state);

// --open: deschide raportul în browser (folosit de rularea programată când emailul nu e configurat sau a eșuat)
if (args.has('--open') && !ALERT && htmlPath && (!mailReady || !delivered || args.has('--always-open')) && results.length) {
  const { exec } = await import('node:child_process');
  exec(process.platform === 'win32' ? `start "" "${htmlPath}"` : `xdg-open "${htmlPath}"`);
}
