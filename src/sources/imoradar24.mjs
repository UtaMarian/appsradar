import { fetchText, decodeEntities, parseNumber, relativeAgeToDate } from '../util.mjs';

function pageData(html) {
  const m = html?.match(/data-page="([^"]*)"/);
  return m ? JSON.parse(decodeEntities(m[1])) : null;
}

function parseFloorLabel(label) {
  // "Etaj 3 / 7", "Parter / 3", "Etaj 8", "Demisol", "Mansardă"
  const t = (label || '').toLowerCase();
  let floor = null, total = null;
  const tm = t.match(/\/\s*(\d+)/);
  if (tm) total = +tm[1];
  if (/parter/.test(t)) floor = 0;
  else if (/demisol|subsol/.test(t)) floor = -1;
  else if (/mansard/.test(t)) floor = 'attic';
  else { const m = t.match(/etaj\s*(\d+)/); if (m) floor = +m[1]; }
  return { floor, total };
}

function parsePostedOn(s) {
  const m = s?.match(/(\d{2})-(\d{2})-(\d{4})/);
  return m ? new Date(+m[3], +m[2] - 1, +m[1], 12) : null;
}

/** Imoradar24: agregator (aduce și anunțurile de pe Imobiliare.ro, care blochează accesul direct). */
export async function fetchImoradar(cfg, _cache, log) {
  const cutoff = Date.now() - cfg.maxAgeHours * 3600e3;
  const builds = ['new-build', 'off-plan'];
  if (cfg.minYear <= 2018) builds.push('established-2011-2018');
  if (cfg.minYear <= 2010) builds.push('established-2001-2010'); // anul exact e verificat apoi local

  const parts = [
    `price[min]=${cfg.price.min}`, `price[max]=${cfg.price.max}`,
    `bedrooms[]=${cfg.rooms}`, ...builds.map(b => `build[]=${b}`),
    'sort=latest',
  ];
  if (cfg.floor.excludeLast) parts.push('floor[]=excluded-last-floor');
  const base = `https://www.imoradar24.ro/apartamente-de-vanzare/bucuresti?${parts.join('&')}`;

  const out = [];
  for (let page = 1; page <= cfg.maxPagesPerSource; page++) {
    const j = pageData(await fetchText(page > 1 ? `${base}&page=${page}` : base));
    const list = j?.props?.sections?.find(s => s.type === 'results-list')?.data?.listings;
    if (!list?.length) break;
    let fresh = 0;
    for (const l of list) {
      const src = l.sellerSources?.[0] || {};
      const created = parsePostedOn(src.postedOn) || relativeAgeToDate(l.createdAt);
      if (!created || created < cutoff) continue;
      fresh++;
      const h = Object.fromEntries((l.highlights || []).map(x => [x.key, x.label]));
      const { floor, total } = parseFloorLabel(h.floor_number);
      const yearM = (h.year_built || '').match(/\b(19|20)\d{2}\b/);
      const yb = (h.year_built || '').toLowerCase();
      out.push({
        id: `imoradar:${l.id}`, source: `Imoradar24 (${l.sourceName || src.sourceName || '?'})`,
        url: l.url?.startsWith('/') ? `https://www.imoradar24.ro${l.url}` : l.url, // unele linkuri vin relative
        title: l.title || l.heading,
        price: parseNumber(l.price),
        area: parseNumber(h.usable_surface),
        rooms: cfg.rooms,
        floor, totalFloors: total,
        year: yearM ? +yearM[0] : null,
        underConstruction: /construc|plan/.test(yb),
        lat: null, lon: null, coordsPrecise: false, coordsRadiusM: null,
        metroDistanceM: typeof l.metroDistance === 'number' ? l.metroDistance : parseNumber(l.metroDistance),
        locationText: l.location || l.address || '',
        description: [l.heading, l.descriptionPreview].filter(Boolean).join('. '),
        createdAt: created,
        isPrivate: src.sellerType === 'private' || l.photoOverlayBadges?.sellerType === 'Proprietar',
        seller: l.agencyName || src.sellerName || '',
        image: l.images?.[0]?.src ?? null,
      });
    }
    if (fresh === 0) break;
  }
  log(`Imoradar24: ${out.length} anunțuri din ultimele ${cfg.maxAgeHours}h`);
  return out;
}
