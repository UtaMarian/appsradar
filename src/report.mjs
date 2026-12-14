import { escapeHtml as e } from './util.mjs';

const fmt = n => Math.round(n).toLocaleString('ro-RO');
export const floorLabel = l =>
  l.floor == null ? 'etaj ?' : l.floor === 'attic' ? 'mansardă' : l.floor === 0 ? 'parter' : `etaj ${l.floor}${l.totalFloors ? '/' + l.totalFloors : ''}`;
export const yearLabel = l => l.underConstruction ? (l.year ? `în construcție (${l.year})` : 'în construcție') : (l.year ? `bloc ${l.year}` : 'an ?');
export const ageLabel = d => {
  const h = (Date.now() - d.getTime()) / 3600e3;
  return h < 1 ? 'acum' : h < 24 ? `acum ${Math.round(h)} h` : `acum ${Math.round(h / 24)} zile`;
};

export function renderHtml({ results, stats, date, median, cfg }) {
  const cards = results.map((l, i) => `
  <article class="card">
    <a class="img" href="${e(l.url)}" target="_blank" rel="noopener">${l.image ? `<img src="${e(l.image)}" loading="lazy" alt="">` : '<div class="noimg">fără poză</div>'}</a>
    <div class="body">
      <div class="top"><span class="rank">#${i + 1}</span><span class="score" title="scor">${l.score}</span><span class="src">${e(l.source)}</span><span class="age">${ageLabel(l.createdAt)}</span></div>
      <h2><a href="${e(l.url)}" target="_blank" rel="noopener">${e(l.title)}</a></h2>
      <div class="price">${fmt(l.price)} € <small>· ${fmt(l.area)} m² · ${fmt(l.pricePerSqm)} €/m²</small></div>
      <div class="facts">
        <span>📍 ${e(l.zone)}${l.locationHow === 'hartă' ? ' ✓' : ''}</span>
        <span>🏢 ${e(floorLabel(l))}</span>
        <span>🏗️ ${e(yearLabel(l))}</span>
        ${l.nearestMetro?.distance != null ? `<span>🚇 ${l.nearestMetro.name ? e(l.nearestMetro.name) + ' ' : ''}${fmt(l.nearestMetro.distance)} m</span>` : ''}
        <span>👤 ${e(l.isPrivate ? 'proprietar' : (l.seller || 'agenție'))}</span>
      </div>
      ${l.scoreWhy?.length ? `<div class="why">${l.scoreWhy.map(e).join(' · ')}</div>` : ''}
      ${l.warnings?.length ? `<div class="warn">⚠ ${[...new Set(l.warnings)].map(e).join(' · ')}</div>` : ''}
      ${l.alsoOn?.length ? `<div class="also">Și pe: ${l.alsoOn.map(a => `<a href="${e(a.url)}" target="_blank" rel="noopener">${e(a.source)}</a>`).join(', ')}</div>` : ''}
      <div class="id">${e(l.id)}</div>
    </div>
  </article>`).join('');

  const statLines = Object.entries(stats.perSource).map(([k, v]) => `<li>${e(k)}: ${v}</li>`).join('');
  const reasons = Object.entries(stats.rejected).sort((a, b) => b[1] - a[1]).slice(0, 8)
    .map(([k, v]) => `<li>${e(k)}: ${v}</li>`).join('');
  const errors = stats.errors.map(x => `<li class="err">${e(x)}</li>`).join('');

  return `<!DOCTYPE html>
<html lang="ro"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Radar apartamente · ${e(date)}</title>
<style>
  :root{--bg:#f6f5f2;--card:#fff;--ink:#1d1d1b;--muted:#6b6a66;--line:#e4e2dc;--accent:#1f6f5c;--warn:#9a5b00}
  @media (prefers-color-scheme:dark){:root{--bg:#161615;--card:#21211f;--ink:#ecebe6;--muted:#a3a29c;--line:#34332f;--accent:#5cc3a5;--warn:#e0a85a}}
  *{box-sizing:border-box}body{margin:0;font:15px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;background:var(--bg);color:var(--ink)}
  header{max-width:1100px;margin:0 auto;padding:28px 20px 8px}h1{margin:0 0 4px;font-size:24px}header p{margin:0;color:var(--muted)}
  main{max-width:1100px;margin:0 auto;padding:12px 20px 40px;display:grid;gap:14px}
  .card{display:grid;grid-template-columns:260px 1fr;background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden}
  @media (max-width:700px){.card{grid-template-columns:1fr}.img{height:200px}}
  .img{display:block;background:var(--line)}.img img{width:100%;height:100%;object-fit:cover;display:block}.noimg{padding:40px;color:var(--muted);text-align:center}
  .body{padding:14px 16px;display:flex;flex-direction:column;gap:6px;min-width:0}
  .top{display:flex;gap:10px;align-items:center;font-size:13px;color:var(--muted)}
  .rank{font-weight:700;color:var(--ink)}.score{background:var(--accent);color:#fff;border-radius:999px;padding:1px 9px;font-weight:600}
  @media (prefers-color-scheme:dark){.score{color:#0d1f1a}}
  .age{margin-left:auto}
  h2{margin:0;font-size:16px;font-weight:600}h2 a{color:inherit;text-decoration:none}h2 a:hover{text-decoration:underline}
  .price{font-size:20px;font-weight:700}.price small{font-size:14px;font-weight:500;color:var(--muted)}
  .facts{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:14px}
  .why{font-size:13px;color:var(--accent)}.warn{font-size:13px;color:var(--warn)}.also{font-size:13px}.also a{color:var(--accent)}
  .id{font-size:11px;color:var(--muted);font-family:ui-monospace,monospace;margin-top:auto}
  details{max-width:1100px;margin:0 auto 40px;padding:0 20px;color:var(--muted);font-size:14px}.err{color:var(--warn)}
  .empty{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:30px;text-align:center;color:var(--muted)}
</style></head><body>
<header>
  <h1>Radar apartamente · ${e(date)}</h1>
  <p>${results.length} anunțuri noi (max ${cfg.maxResults}) din ultimele ${cfg.maxAgeHours} h · 2 camere · ${fmt(cfg.price.min)}–${fmt(cfg.price.max)} € · ${cfg.area.min}–${cfg.area.max} m² · bloc ${cfg.minYear}+ · etaj intermediar${median ? ` · mediana azi: ${fmt(median)} €/m²` : ''}</p>
</header>
<main>${cards || '<div class="empty">Niciun anunț nou care să corespundă azi.</div>'}</main>
<details><summary>Statistici rulare</summary>
  <p>Colectate pe surse:</p><ul>${statLines}</ul>
  <p>Trecute de filtre: ${stats.passed} · după eliminarea duplicatelor: ${stats.unique} · deja arătate în zilele trecute: ${stats.alreadyShown} · noi: ${stats.fresh}</p>
  <p>Motive principale de excludere:</p><ul>${reasons}</ul>
  ${errors ? `<p>Erori:</p><ul>${errors}</ul>` : ''}
  <p>Ca să nu mai vezi un anunț, adaugă id-ul lui (ex. <code>storia:123</code>) pe un rând în <code>data/ignorate.txt</code>.</p>
</details>
</body></html>`;
}
