import { fetchText, stripHtml } from '../util.mjs';

function prerendered(html) {
  const m = html?.match(/window\.__PRERENDERED_STATE__\s*=\s*("(?:[^"\\]|\\.)*")/);
  return m ? JSON.parse(JSON.parse(m[1])) : null;
}

function parseOlxFloor(v) {
  if (!v) return null;
  if (/parter/.test(v)) return 0;
  if (/demisol|subsol/.test(v)) return -1;
  if (/mansard/.test(v)) return 'attic';
  if (/peste|above/.test(v)) return 11;
  const m = v.match(/(\d+)/);
  return m ? +m[1] : null;
}

const ROOMS_SLUG = { 1: 'garsoniere', 2: '2-camere', 3: '3-camere', 4: '4-camere' };

/** OLX: datele sunt în JSON-ul din pagină (descriere completă inclusă), nu e nevoie de pagini de detaliu. */
export async function fetchOlx(cfg, _cache, log) {
  const cutoff = Date.now() - cfg.maxAgeHours * 3600e3;
  const q = new URLSearchParams({
    currency: 'EUR',
    'search[order]': 'created_at:desc',
    'search[filter_float_price:from]': cfg.price.min,
    'search[filter_float_price:to]': cfg.price.max,
    'search[filter_float_m:from]': cfg.area.min,
    'search[filter_float_m:to]': cfg.area.max,
  });
  const base = `https://www.olx.ro/imobiliare/apartamente-garsoniere-de-vanzare/${ROOMS_SLUG[cfg.rooms] || '2-camere'}/bucuresti/`;

  const out = [];
  const seen = new Set();
  for (let page = 1; page <= cfg.maxPagesPerSource; page++) {
    if (page > 1) q.set('page', String(page));
    const st = prerendered(await fetchText(`${base}?${q}`));
    const ads = st?.listing?.listing?.ads;
    if (!ads?.length) break;
    let freshOnPage = 0;
    for (const a of ads) {
      if (seen.has(a.id)) continue;
      seen.add(a.id);
      const created = new Date(a.createdTime);
      if (!a.isPromoted && created >= cutoff) freshOnPage++;
      if (created < cutoff) continue;
      const P = Object.fromEntries((a.params || []).map(p => [p.key, p]));
      const desc = stripHtml(a.description).slice(0, 4000);
      out.push({
        id: `olx:${a.id}`, source: 'OLX',
        url: a.url,
        title: a.title,
        price: a.price?.regularPrice?.currencyCode === 'EUR' ? a.price.regularPrice.value : null,
        area: P.m ? parseFloat(P.m.normalizedValue) : null,
        rooms: cfg.rooms,
        floor: parseOlxFloor(P.floor?.normalizedValue),
        totalFloors: null,
        year: null,
        yearBucket: P.constructie?.normalizedValue ?? null,
        underConstruction: false,
        lat: a.map?.lat ?? null, lon: a.map?.lon ?? null,
        coordsPrecise: a.map?.show_detailed === true,
        coordsRadiusM: a.map?.show_detailed ? 100 : (a.map?.radius ?? 3) * 1000,
        locationText: [a.location?.city?.name, a.location?.district?.name].filter(Boolean).join(', '),
        description: desc,
        createdAt: created,
        isPrivate: a.isBusiness === false,
        seller: a.user?.name || (a.isBusiness ? 'Agenție' : 'Proprietar'),
        image: a.photos?.[0] ?? null,
      });
    }
    if (freshOnPage === 0) break; // am trecut de fereastra de timp
  }
  log(`OLX: ${out.length} anunțuri din ultimele ${cfg.maxAgeHours}h`);
  return out;
}
