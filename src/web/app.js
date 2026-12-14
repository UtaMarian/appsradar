// Interfața radarului: istoric rulări, anunțuri urmărite, vizionări. Fără framework, fără build.

const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = n => (n == null || !Number.isFinite(+n)) ? '?' : Math.round(n).toLocaleString('ro-RO');

const api = async (url, opts = {}) => {
  const res = await fetch(url, {
    ...opts,
    headers: { 'Content-Type': 'application/json' },
    body: opts.body && JSON.stringify(opts.body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
};

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2500);
}

// ---------- date ----------
const S = { runs: [], watch: {}, ignored: new Set(), runCache: {} };

async function loadBase() {
  const [runs, watch, ignored, last] = await Promise.all([api('/api/runs'), api('/api/watch'), api('/api/ignored'), api('/api/last-check')]);
  S.runs = runs;
  S.watch = watch;
  S.ignored = new Set(ignored);
  updateCounts();
  if (last.at) {
    const d = new Date(last.at);
    const when = localDay(last.at) === todayStr() ? `azi ${timeLabel(last.at)}` : `${dateShort(last.at)} ${timeLabel(last.at)}`;
    $('#lastCheck').textContent = `Ultima verificare: ${when}${last.errors?.length ? ' ⚠' : ''}`;
    $('#lastCheck').title = last.errors?.length ? `Erori: ${last.errors.join(' · ')}` : d.toLocaleString('ro-RO');
  }
}

// ---------- urmărire preț ----------
/** Ultima schimbare de preț față de prețul inițial: {diff, first, last} sau null */
function priceTrend(w) {
  const h = w.tracking?.history || [];
  if (h.length < 2) return null;
  return { first: h[0].price, last: h.at(-1).price, diff: h.at(-1).price - h[0].price };
}
function trackingBadge(w) {
  if (w.tracking?.state === 'dispărut') return '<span class="gone">❌ nu mai e online</span>';
  const t = priceTrend(w);
  if (!t || !t.diff) return '';
  return t.diff < 0 ? `<span class="drop">📉 −${fmt(-t.diff)} €</span>` : `<span class="rise">📈 +${fmt(t.diff)} €</span>`;
}
const changeText = c => c.type === 'pret'
  ? `${c.new < c.old ? '📉' : '📈'} ${fmt(c.old)} € → <b>${fmt(c.new)} €</b>`
  : c.type === 'disparut' ? '❌ nu mai e online' : '↩ din nou online';
async function getRun(id) {
  if (!S.runCache[id]) S.runCache[id] = await api(`/api/runs/${id}`);
  return S.runCache[id];
}
function updateCounts() {
  const list = Object.values(S.watch);
  $('#watchCount').textContent = list.filter(w => !['respins', 'cumpărat'].includes(w.status)).length || '';
  $('#viewCount').textContent = list.filter(w => w.viewing?.date && w.viewing.date >= todayStr()).length || '';
}

// ---------- formatare ----------
const pad = n => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const localDay = iso => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dayLabel = day => new Date(day + 'T12:00').toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long' });
const timeLabel = iso => new Date(iso).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' });
const dateShort = iso => iso ? new Date(iso).toLocaleDateString('ro-RO', { day: 'numeric', month: 'short' }) : '';
const floorLabel = l => l.floor == null ? 'etaj ?' : l.floor === 'attic' ? 'mansardă' : l.floor === 0 ? 'parter' : `etaj ${l.floor}${l.totalFloors ? '/' + l.totalFloors : ''}`;
const yearLabel = l => l.underConstruction ? (l.year ? `în construcție (${l.year})` : 'în construcție') : (l.year ? `bloc ${l.year}` : 'an ?');
const stars = n => n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '';

const STATUSES = ['nou', 'de contactat', 'vizionare programată', 'vizionat', 'ofertă făcută', 'cumpărat', 'respins'];

const CHECKLIST = [
  ['Acte', [
    ['intabulare', 'Intabulat, extras CF recent fără sarcini'],
    ['cadastru', 'Cadastru / releveu conform cu realitatea'],
    ['receptie', 'Proces-verbal de recepție a blocului'],
    ['certEnergetic', 'Certificat energetic'],
    ['autorizatie', 'Autorizație de construire (bloc nou)'],
  ]],
  ['Bloc', [
    ['anReal', 'Anul real al blocului confirmat'],
    ['seismic', 'Fără risc seismic / structură verificată'],
    ['izolatie', 'Izolație exterioară bună'],
    ['lift', 'Lift funcțional'],
    ['parcare', 'Loc de parcare (preț / disponibilitate)'],
    ['intretinere', 'Cheltuieli de întreținere aflate'],
  ]],
  ['Apartament', [
    ['lumina', 'Lumină / orientare bună'],
    ['mucegai', 'Fără mucegai sau igrasie'],
    ['apa', 'Presiune apă caldă/rece bună'],
    ['centrala', 'Centrală proprie, verificată'],
    ['zgomot', 'Zgomot acceptabil (stradă, vecini)'],
    ['geamuri', 'Geamuri / tâmplărie în stare bună'],
    ['semnal', 'Semnal telefon / internet'],
    ['compartimentare', 'Compartimentare potrivită'],
  ]],
  ['Zonă', [
    ['metroReal', 'Drumul real până la metrou verificat'],
    ['magazine', 'Magazine, farmacie aproape'],
    ['traficDim', 'Trafic dimineața verificat'],
    ['vecinatati', 'Vecinătăți OK (șantiere, cluburi, depozite)'],
  ]],
];
const CHECK_TOTAL = CHECKLIST.reduce((n, [, items]) => n + items.length, 0);

// ---------- carduri ----------
function card(l, i, { showRank = true } = {}) {
  const watched = S.watch[l.id];
  const ignored = S.ignored.has(l.id);
  const metro = l.nearestMetro?.distance != null ? `<span>🚇 ${l.nearestMetro.name ? esc(l.nearestMetro.name) + ' ' : ''}${fmt(l.nearestMetro.distance)} m</span>` : '';
  return `
  <article class="card${watched ? ' watched' : ''}${ignored ? ' ignored' : ''}" data-id="${esc(l.id)}">
    <a class="img" href="${esc(l.url)}" target="_blank" rel="noopener">${l.image ? `<img src="${esc(l.image)}" loading="lazy" alt="">` : '<div class="noimg">fără poză</div>'}</a>
    <div class="body">
      <div class="top">${showRank ? `<span class="rank">#${i + 1}</span>` : ''}${l.score != null ? `<span class="score" title="scor">${l.score}</span>` : ''}<span>${esc(l.source)}</span><span class="age">publicat ${esc(dateShort(l.createdAt))}</span></div>
      <h2><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.title)}</a></h2>
      <div class="price">${fmt(l.price)} € <small>· ${fmt(l.area)} m² · ${fmt(l.pricePerSqm)} €/m²</small></div>
      <div class="facts">
        <span>📍 ${esc(l.zone)}${l.locationHow === 'hartă' ? ' ✓' : ''}</span>
        <span>🏢 ${esc(floorLabel(l))}</span>
        <span>🏗️ ${esc(yearLabel(l))}</span>
        ${metro}
        <span>👤 ${esc(l.isPrivate ? 'proprietar' : (l.seller || 'agenție'))}</span>
      </div>
      ${l.scoreWhy?.length ? `<div class="why">${l.scoreWhy.map(esc).join(' · ')}</div>` : ''}
      ${l.warnings?.length ? `<div class="warn">⚠ ${[...new Set(l.warnings)].map(esc).join(' · ')}</div>` : ''}
      ${l.alsoOn?.length ? `<div class="why">Și pe: ${l.alsoOn.map(a => `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.source)}</a>`).join(', ')}</div>` : ''}
      <div class="actions">
        ${watched
          ? `<a class="status" href="#/urmarite/${encodeURIComponent(l.id)}">✓ ${esc(watched.status)} · deschide</a>`
          : `<button class="small" data-act="watch">☆ Urmărește</button>`}
        ${ignored
          ? `<button class="small ghost" data-act="unignore">Reafișează</button>`
          : `<button class="small ghost" data-act="ignore" title="Adaugă în data/ignorate.txt">Ignoră</button>`}
        <span class="id">${esc(l.id)}</span>
      </div>
    </div>
  </article>`;
}

function bindCards(root, byId) {
  root.addEventListener('click', async ev => {
    const btn = ev.target.closest('button[data-act]');
    if (!btn) return;
    const id = btn.closest('.card').dataset.id;
    const l = byId[id];
    btn.disabled = true;
    try {
      if (btn.dataset.act === 'watch') {
        S.watch[id] = await api(`/api/watch/${encodeURIComponent(id)}`, { method: 'PUT', body: { listing: l, status: 'nou' } });
        updateCounts();
        location.hash = `#/urmarite/${encodeURIComponent(id)}`;
        return;
      }
      if (btn.dataset.act === 'ignore') {
        await api('/api/ignored', { method: 'POST', body: { id, title: l?.title } });
        S.ignored.add(id);
        toast('Nu va mai apărea la rulările următoare');
      }
      if (btn.dataset.act === 'unignore') {
        await api(`/api/ignored/${encodeURIComponent(id)}`, { method: 'DELETE' });
        S.ignored.delete(id);
      }
      btn.closest('.card').outerHTML = card(l, [...root.querySelectorAll('.card')].findIndex(c => c.dataset.id === id), { showRank: !!btn.closest('[data-ranked]') });
    } catch (e) {
      toast(`Eroare: ${e.message}`);
      btn.disabled = false;
    }
  });
}

// ---------- pagini ----------
async function pageRuns(runId) {
  if (!S.runs.length) {
    app.innerHTML = `<div class="empty"><p><strong>Nicio rulare salvată încă.</strong></p>
      <p>Apasă „Rulare test” sus (nu marchează nimic și nu trimite email) sau „Rulează acum”.<br>Rulările programate apar aici automat.</p></div>`;
    return;
  }
  const id = runId || S.runs[0].id;
  const byDay = {};
  for (const r of S.runs) (byDay[localDay(r.startedAt)] ||= []).push(r);
  const side = Object.entries(byDay).map(([day, runs]) => `
    <h3>${esc(dayLabel(day))}</h3>
    ${runs.map(r => `<a href="#/rulari/${r.id}" class="${r.id === id ? 'on' : ''}">
      <span>${timeLabel(r.startedAt)} ${r.dryRun ? '<span class="tag">test</span>' : ''}${r.alert ? '<span class="tag">alertă</span>' : ''}${r.errors ? '<span class="tag warn">erori</span>' : ''}</span>
      <small>${r.count} noi${r.changes ? ` · ${r.changes} 🔔` : ''}</small></a>`).join('')}`).join('');

  app.innerHTML = `<div class="split"><aside class="side">${side}</aside><section id="runView"><div class="empty">Se încarcă…</div></section></div>`;
  let run;
  try { run = await getRun(id); } catch (e) { $('#runView').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const all = [...run.results, ...(run.more || [])];
  const byId = Object.fromEntries(all.map(l => [l.id, l]));
  const st = run.stats || {};
  const reasons = Object.entries(st.rejected || {}).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `<li>${esc(k)}: ${v}</li>`).join('');
  const sources = Object.entries(st.perSource || {}).map(([k, v]) => `<li>${esc(k)}: ${v}</li>`).join('');
  const errors = (st.errors || []).map(x => `<li class="warn">${esc(x)}</li>`).join('');

  $('#runView').innerHTML = `
    <div class="head"><h1>${esc(dayLabel(localDay(run.startedAt)))}, ${timeLabel(run.startedAt)}</h1>
      <p>${run.results.length} anunțuri noi${run.median ? ` · mediana: ${fmt(run.median)} €/m²` : ''}${run.dryRun ? ' · rulare test' : ''}</p></div>
    ${run.changes?.length ? `<div class="changes"><h3>Schimbări la anunțurile urmărite</h3>${run.changes.map(c =>
      `<div><a href="#/urmarite/${encodeURIComponent(c.id)}">${esc(c.title || c.id)}</a> · ${changeText(c)}</div>`).join('')}</div>` : ''}
    <div class="list" data-ranked>${run.results.map((l, i) => card(l, i)).join('') || '<div class="empty">Niciun anunț nou la această rulare.</div>'}</div>
    ${run.more?.length ? `<details class="stats"><summary>Încă ${run.more.length} anunțuri noi, sub top</summary><div class="list" style="margin-top:12px">${run.more.map((l, i) => card(l, i, { showRank: false })).join('')}</div></details>` : ''}
    <details class="stats"><summary>Statistici rulare</summary>
      <p>Colectate: ${st.collected ?? '?'} · trecute de filtre: ${st.passed ?? '?'} · unice: ${st.unique ?? '?'} · deja arătate: ${st.alreadyShown ?? '?'} · noi: ${st.fresh ?? '?'}</p>
      <p>Pe surse:</p><ul>${sources}</ul>
      <p>Motive principale de excludere:</p><ul>${reasons}</ul>
      ${errors ? `<p>Erori:</p><ul>${errors}</ul>` : ''}
    </details>`;
  bindCards($('#runView'), byId);
}

function mini(w, extraLeft = '') {
  const l = w.listing || {};
  const v = w.viewing || {};
  const done = Object.values(w.checklist || {}).filter(Boolean).length;
  return `<a class="mini" href="#/urmarite/${encodeURIComponent(w.id)}">
    ${extraLeft}
    ${l.image ? `<img src="${esc(l.image)}" alt="" loading="lazy">` : '<div class="noimg">fără poză</div>'}
    <div style="min-width:0;padding:8px 0">
      <div class="t">${esc(l.title || w.id)}</div>
      <div class="m">${fmt(w.offer || w.tracking?.history?.at(-1)?.price || l.price)} € · ${fmt(l.area)} m² · ${esc(l.zone || '')} ${trackingBadge(w)}</div>
      <div class="m">${v.date ? `📅 ${esc(dayLabel(v.date))}${v.time ? ' ' + esc(v.time) : ''}` : ''}${done ? ` · ✔ ${done}/${CHECK_TOTAL}` : ''}</div>
    </div>
    <div class="r"><span class="status ${w.status === 'respins' ? 'respins' : ''}">${esc(w.status)}</span><div class="stars">${stars(w.rating)}</div></div>
  </a>`;
}

function pageWatchList() {
  const list = Object.values(S.watch).sort((a, b) => (b.rating || 0) - (a.rating || 0) || String(b.updatedAt).localeCompare(a.updatedAt));
  const groups = STATUSES.map(s => [s, list.filter(w => w.status === s)]).filter(([, ws]) => ws.length);
  app.innerHTML = `
    <div class="head"><h1>Anunțuri urmărite</h1><p>${list.length} în total</p>
      <button class="small ghost" id="addManual" style="margin-left:auto">+ Adaugă anunț găsit în altă parte</button></div>
    <form id="manual" class="panel" hidden style="margin-bottom:16px">
      <h3>Anunț adăugat manual</h3>
      <div class="grid2">
        <label>Link<input name="url" type="url" placeholder="https://…" required></label>
        <label>Titlu<input name="title" required></label>
        <label>Preț (€)<input name="price" type="number" min="0"></label>
        <label>Suprafață (m²)<input name="area" type="number" min="0" step="0.1"></label>
        <label>Zonă<input name="zone"></label>
        <label>Link poză (opțional)<input name="image" type="url"></label>
      </div>
      <div class="row" style="margin-top:10px"><button>Adaugă</button></div>
    </form>
    <div class="board">${groups.map(([s, ws]) => `<section class="group"><h2>${esc(s)} · ${ws.length}</h2><div class="list">${ws.map(w => mini(w)).join('')}</div></section>`).join('')
      || '<div class="empty">Nu urmărești niciun anunț încă. Apasă „☆ Urmărește” pe un anunț din istoricul rulărilor.</div>'}</div>`;

  $('#addManual').onclick = () => { $('#manual').hidden = !$('#manual').hidden; };
  $('#manual').onsubmit = async ev => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    const price = +f.price || null, area = +f.area || null;
    const id = `manual:${Date.now()}`;
    const listing = { id, source: 'manual', url: f.url, title: f.title, price, area, zone: f.zone, image: f.image || null,
      pricePerSqm: price && area ? price / area : null, createdAt: new Date().toISOString() };
    S.watch[id] = await api(`/api/watch/${encodeURIComponent(id)}`, { method: 'PUT', body: { listing, status: 'nou' } });
    updateCounts();
    location.hash = `#/urmarite/${encodeURIComponent(id)}`;
  };
}

function pricePanel(w) {
  const l = w.listing || {};
  if (l.source === 'manual') return '<h3>Evoluție preț</h3><p class="saved">Anunțurile adăugate manual nu sunt urmărite automat.</p>';
  const t = w.tracking || {};
  const h = t.history?.length ? t.history : (l.price ? [{ at: w.addedAt, price: l.price }] : []);
  const rows = h.map((x, i) => {
    const prev = h[i - 1]?.price;
    const d = prev != null ? x.price - prev : 0;
    return `<tr><td>${esc(dateShort(x.at))}</td><td>${d ? `<span class="${d < 0 ? 'drop' : 'rise'}">${d < 0 ? '−' : '+'}${fmt(Math.abs(d))} €</span>` : ''}</td><td><b>${fmt(x.price)} €</b></td></tr>`;
  }).join('');
  const state = t.state === 'dispărut'
    ? `<p class="gone">❌ Anunțul nu mai e online din ${esc(dateShort(t.goneAt))} — probabil vândut sau retras.</p>` : '';
  const checked = t.lastChecked ? `verificat ${localDay(t.lastChecked) === todayStr() ? 'azi' : dateShort(t.lastChecked)} ${timeLabel(t.lastChecked)}` : 'neverificat încă';
  return `<div class="row" style="justify-content:space-between"><h3 style="margin:0">Evoluție preț</h3>
      <button class="small ghost" id="checkNow">Verifică acum</button></div>
    ${state}
    <table class="ph" style="margin-top:8px">${rows}</table>
    <p class="saved" style="margin-top:8px">${esc(checked)}${t.lastError ? ` · ⚠ ${esc(t.lastError)}` : ''} · se verifică automat la rulări; primești email dacă prețul se schimbă sau anunțul dispare.</p>`;
}

function pageWatchDetail(id) {
  const w = S.watch[id];
  if (!w) { app.innerHTML = `<a class="back" href="#/urmarite">← Urmărite</a><div class="empty">Anunțul nu mai e în lista de urmărite.</div>`; return; }
  const l = w.listing || {};
  const v = w.viewing || {};
  const ck = w.checklist || {};
  const metro = l.nearestMetro?.distance != null ? ` · 🚇 ${esc(l.nearestMetro.name || '')} ${fmt(l.nearestMetro.distance)} m` : '';

  app.innerHTML = `
    <a class="back" href="#/urmarite">← Urmărite</a>
    <div class="detail">
      <div>
        <div class="panel">
          ${l.image ? `<img class="hero" src="${esc(l.image)}" alt="">` : ''}
          <h3><a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.title || id)}</a></h3>
          <div class="price">${fmt(l.price)} € <small>· ${fmt(l.area)} m² · ${fmt(l.pricePerSqm)} €/m²</small></div>
          <div class="facts" style="margin-top:6px">
            ${l.zone ? `<span>📍 ${esc(l.zone)}${metro}</span>` : ''}
            ${l.source !== 'manual' ? `<span>🏢 ${esc(floorLabel(l))}</span><span>🏗️ ${esc(yearLabel(l))}</span>` : ''}
            ${l.seller || l.isPrivate != null ? `<span>👤 ${esc(l.isPrivate ? 'proprietar' : (l.seller || 'agenție'))}</span>` : ''}
          </div>
          ${l.warnings?.length ? `<div class="warn" style="margin-top:6px">⚠ ${[...new Set(l.warnings)].map(esc).join(' · ')}</div>` : ''}
          ${l.alsoOn?.length ? `<div class="why">Și pe: ${l.alsoOn.map(a => `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.source)}</a>`).join(', ')}</div>` : ''}
          ${l.description ? `<details style="margin-top:8px"><summary>Descriere</summary><p style="white-space:pre-wrap;font-size:14px">${esc(l.description)}</p></details>` : ''}
          <p class="saved" style="margin-top:10px">Urmărit din ${esc(dateShort(w.addedAt))} · <code>${esc(id)}</code></p>
        </div>
        <div class="panel" id="pricePanel">${pricePanel(w)}</div>
        <div class="panel">
          <h3>Bani</h3>
          <div class="grid2">
            <label>Ofertă / preț negociat (€)<input data-f="offer" type="number" min="0" value="${esc(w.offer ?? '')}"></label>
            <label>Întreținere lunară (lei)<input data-f="monthlyCosts" type="number" min="0" value="${esc(w.monthlyCosts ?? '')}"></label>
            <label>Loc de parcare (€)<input data-f="parkingPrice" type="number" min="0" value="${esc(w.parkingPrice ?? '')}"></label>
            <label>Renovare estimată (€)<input data-f="renovation" type="number" min="0" value="${esc(w.renovation ?? '')}"></label>
          </div>
          <p id="costs" class="saved" style="margin-top:10px"></p>
        </div>
      </div>
      <div>
        <div class="panel">
          <div class="row" style="justify-content:space-between"><h3 style="margin:0">Vizionare</h3><span class="saved" id="saved"></span></div>
          <div class="grid3" style="margin-top:10px">
            <label>Status<select data-f="status">${STATUSES.map(s => `<option ${s === w.status ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
            <label>Data<input data-f="viewing.date" type="date" value="${esc(v.date || '')}"></label>
            <label>Ora<input data-f="viewing.time" type="time" value="${esc(v.time || '')}"></label>
          </div>
          <div class="grid3" style="margin-top:10px">
            <label>Persoană de contact<input data-f="viewing.contactName" value="${esc(v.contactName || '')}"></label>
            <label>Telefon<input data-f="viewing.phone" type="tel" value="${esc(v.phone || '')}"></label>
            <label>Adresa exactă<input data-f="viewing.address" value="${esc(v.address || '')}"></label>
          </div>
          <div class="row" style="margin-top:12px">
            <span class="saved">Impresie:</span>
            <div class="rate">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-rate="${n}" class="${(w.rating || 0) >= n ? 'on' : ''}" title="${n}/5">★</button>`).join('')}</div>
            <span id="gcal" style="margin-left:auto"></span>
          </div>
        </div>
        <div class="panel">
          <h3>Notițe</h3>
          <label>Detalii, întrebări pentru vânzător, impresii<textarea data-f="notes" placeholder="ex: de întrebat dacă loc de parcare e inclus; vecinul de sus are câine…">${esc(w.notes || '')}</textarea></label>
          <div class="grid2" style="margin-top:10px">
            <label>Plusuri<textarea data-f="pros" style="min-height:70px">${esc(w.pros || '')}</textarea></label>
            <label>Minusuri<textarea data-f="cons" style="min-height:70px">${esc(w.cons || '')}</textarea></label>
          </div>
        </div>
        <div class="panel">
          <h3>Checklist <span class="saved" id="ckCount"></span></h3>
          <div class="checks">${CHECKLIST.map(([g, items]) => `<h4>${esc(g)}</h4>${items.map(([k, t]) =>
            `<label><input type="checkbox" data-ck="${k}" ${ck[k] ? 'checked' : ''}> ${esc(t)}</label>`).join('')}`).join('')}</div>
        </div>
        <div class="row" style="margin-top:14px;justify-content:flex-end"><button class="danger small" id="remove">Scoate din urmărite</button></div>
      </div>
    </div>`;

  const set = (obj, keyPath, val) => {
    const ks = keyPath.split('.');
    let o = obj;
    for (const k of ks.slice(0, -1)) o = o[k] ||= {};
    o[ks.at(-1)] = val;
  };
  const refreshExtras = () => {
    $('#ckCount').textContent = `${Object.values(w.checklist || {}).filter(Boolean).length}/${CHECK_TOTAL}`;
    const price = +w.offer || +l.price || 0;
    if (price) {
      const notary = price * 0.015;   // estimare: notar + taxe + CF ≈ 1–2%
      const total = price + notary + (+w.parkingPrice || 0) + (+w.renovation || 0);
      $('#costs').textContent = `Cost total estimat: ~${fmt(total)} € (preț ${fmt(price)} + ~${fmt(notary)} notar/taxe${w.parkingPrice ? ` + ${fmt(w.parkingPrice)} parcare` : ''}${w.renovation ? ` + ${fmt(w.renovation)} renovare` : ''}). Comisionul agenției nu e inclus.`;
    } else $('#costs').textContent = '';
    const vv = w.viewing || {};
    if (vv.date) {
      const [y, mo, d] = vv.date.split('-');
      const [hh, mm] = (vv.time || '18:00').split(':');
      const start = `${y}${mo}${d}T${hh}${mm}00`;
      const endD = new Date(+y, +mo - 1, +d, +hh + 1, +mm);
      const end = `${endD.getFullYear()}${pad(endD.getMonth() + 1)}${pad(endD.getDate())}T${pad(endD.getHours())}${pad(endD.getMinutes())}00`;
      const q = new URLSearchParams({ action: 'TEMPLATE', text: `Vizionare: ${l.title || id}`, dates: `${start}/${end}`,
        details: [l.url, vv.contactName || vv.phone ? `Contact: ${[vv.contactName, vv.phone].filter(Boolean).join(' ')}` : ''].filter(Boolean).join('\n'),
        location: vv.address || l.zone || '' });
      $('#gcal').innerHTML = `<a href="https://calendar.google.com/calendar/render?${q}" target="_blank" rel="noopener">+ Google Calendar</a>`;
    } else $('#gcal').innerHTML = '';
  };
  refreshExtras();

  let timer;
  const save = () => {
    $('#saved').textContent = 'Se salvează…';
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        const { listing, tracking, ...rest } = w; // anunțul e deja salvat pe server; trimitem doar câmpurile editabile
        const saved = await api(`/api/watch/${encodeURIComponent(id)}`, { method: 'PUT', body: rest });
        w.updatedAt = saved.updatedAt;
        updateCounts();
        $('#saved').textContent = 'Salvat ✓';
      } catch (e) { $('#saved').textContent = `Eroare: ${e.message}`; }
    }, 500);
  };

  app.addEventListener('input', onInput);
  app.addEventListener('click', onClick);
  function onInput(ev) {
    const el = ev.target;
    if (el.dataset.f) {
      const num = el.type === 'number';
      set(w, el.dataset.f, num ? (el.value === '' ? null : +el.value) : el.value);
      // dacă pui o dată și statusul e încă la început, trece automat pe „vizionare programată”
      if (el.dataset.f === 'viewing.date' && el.value && ['nou', 'de contactat'].includes(w.status)) {
        w.status = 'vizionare programată';
        $('[data-f="status"]').value = w.status;
      }
    } else if (el.dataset.ck) {
      (w.checklist ||= {})[el.dataset.ck] = el.checked;
    } else return;
    refreshExtras();
    save();
  }
  async function onClick(ev) {
    if (ev.target.id === 'checkNow') {
      const btn = ev.target;
      btn.disabled = true;
      btn.textContent = 'Se verifică…';
      try {
        const { changes, watch } = await api('/api/watch-check', { method: 'POST', body: { id } });
        w.tracking = watch[id]?.tracking;
        S.watch[id] = w;
        $('#pricePanel').innerHTML = pricePanel(w);
        toast(changes.length ? 'S-a schimbat ceva — vezi mai sus' : 'Nicio schimbare de preț');
      } catch (e) {
        toast(`Eroare: ${e.message}`);
        btn.disabled = false;
        btn.textContent = 'Verifică acum';
      }
      return;
    }
    const r = ev.target.closest('[data-rate]');
    if (r) {
      const n = +r.dataset.rate;
      w.rating = w.rating === n ? 0 : n;
      app.querySelectorAll('[data-rate]').forEach(b => b.classList.toggle('on', +b.dataset.rate <= w.rating));
      save();
    }
    if (ev.target.id === 'remove' && confirm('Scoți anunțul din urmărite? Notițele se pierd.')) {
      await api(`/api/watch/${encodeURIComponent(id)}`, { method: 'DELETE' });
      delete S.watch[id];
      updateCounts();
      location.hash = '#/urmarite';
    }
  }
  cleanup = () => { app.removeEventListener('input', onInput); app.removeEventListener('click', onClick); };
}

function pageViewings() {
  const list = Object.values(S.watch).filter(w => w.viewing?.date)
    .map(w => ({ w, key: `${w.viewing.date} ${w.viewing.time || '99:99'}` }));
  const today = todayStr();
  const upcoming = list.filter(x => x.w.viewing.date >= today).sort((a, b) => a.key.localeCompare(b.key));
  const past = list.filter(x => x.w.viewing.date < today).sort((a, b) => b.key.localeCompare(a.key));
  const when = w => `<div class="when">${esc(new Date(w.viewing.date + 'T12:00').toLocaleDateString('ro-RO', { day: 'numeric', month: 'short' }))}<small>${esc(w.viewing.time || 'oră ?')} · ${esc(new Date(w.viewing.date + 'T12:00').toLocaleDateString('ro-RO', { weekday: 'short' }))}</small></div>`;
  app.innerHTML = `
    <div class="head"><h1>Vizionări</h1><p>${upcoming.length} programate</p>
      <a href="/api/calendar.ics" style="margin-left:auto" title="Importă în Google Calendar, Outlook sau telefon">⬇ Export calendar (.ics)</a></div>
    <div class="list vlist">${upcoming.map(x => mini(x.w, when(x.w))).join('') || '<div class="empty">Nicio vizionare programată. Deschide un anunț urmărit și pune o dată.</div>'}</div>
    ${past.length ? `<h2 style="font-size:14px;color:var(--muted);text-transform:uppercase;margin:26px 0 8px">Trecute</h2><div class="list vlist">${past.map(x => mini(x.w, when(x.w))).join('')}</div>` : ''}`;
}

// ---------- rulare din interfață ----------
async function startRun(mode) {
  if (mode === 'full' && !confirm('Rulare normală: anunțurile găsite vor fi marcate ca văzute și, dacă emailul e configurat, se trimite emailul. Continui?')) return;
  try {
    await api('/api/run', { method: 'POST', body: { mode } });
  } catch (e) { toast(e.message); }
  pollRun();
}
async function pollRun(onlyIfRunning = false) {
  const box = $('#runlog');
  const job = await api('/api/run');
  if (!job.startedAt || (onlyIfRunning && !job.running)) return;
  box.hidden = false;
  $('#runDry').disabled = $('#runFull').disabled = job.running;
  $('#runlogTitle').textContent = job.running ? `Rulare ${job.mode === 'dry' ? 'test ' : ''}în curs… (durează câteva minute)` : (job.exitCode === 0 ? 'Rulare terminată ✓' : `Rulare terminată cu eroare (cod ${job.exitCode})`);
  const pre = $('#runlog pre');
  pre.textContent = job.log;
  pre.scrollTop = pre.scrollHeight;
  if (job.running) setTimeout(pollRun, 1500);
  else if (box.dataset.wasRunning) {
    delete box.dataset.wasRunning;
    await loadBase();
    location.hash = '#/rulari';
    route();
  }
  if (job.running) box.dataset.wasRunning = '1';
}
$('#runDry').onclick = () => startRun('dry');
$('#runFull').onclick = () => startRun('full');
$('#runlogClose').onclick = () => { $('#runlog').hidden = true; };

// ---------- rutare ----------
let cleanup = null;
async function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  const [, tab = 'rulari', arg] = location.hash.replace(/^#/, '').split('/');
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.tab === tab));
  const id = arg && decodeURIComponent(arg);
  if (tab === 'urmarite') return id ? pageWatchDetail(id) : pageWatchList();
  if (tab === 'vizionari') return pageViewings();
  return pageRuns(id);
}
window.addEventListener('hashchange', route);

await loadBase().catch(e => { app.innerHTML = `<div class="empty">Nu pot încărca datele: ${esc(e.message)}</div>`; throw e; });
route();
pollRun(true).catch(() => {});
