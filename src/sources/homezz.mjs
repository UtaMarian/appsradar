import { fetchText, parseNumber, stripHtml } from '../util.mjs';

const BASE = 'https://www.homezz.ro';

function nextData(html) {
  const m = html?.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  return m ? JSON.parse(m[1]).props.pageProps : null;
}

/** "2 camere • 53 m² • etajul 9/10 • 2025 • decomandat" / "parter/10" / "mansardă/3" */
function parseSubtitle(s) {
  const out = { area: null, floor: null, totalFloors: null, year: null };
  for (const part of String(s || '').split('•').map(x => x.trim().toLowerCase())) {
    let m;
    if ((m = part.match(/^([\d.,]+)\s*m/))) out.area = parseNumber(m[1]);
    else if ((m = part.match(/^(etajul\s*(\d+)|parter|demisol|subsol|mansard\S*)(?:\s*\/\s*(\d+))?/))) {
      out.floor = m[2] != null ? +m[2] : /parter/.test(m[1]) ? 0 : /demisol|subsol/.test(m[1]) ? -1 : 'attic';
      if (m[3]) out.totalFloors = +m[3];
    } else if ((m = part.match(/^(19|20)\d{2}$/))) out.year = +part;
  }
  return out;
}

/** "2026-12-14 17:32:09" (ora României) -> Date */
const localDate = s => (s ? new Date(String(s).replace(' ', 'T')) : null);

/**
 * Homezz: filtrele (camere, preț, suprafață, an) merg în URL, sortat după data publicării.
 * Lista are etaj/an/suprafață; descrierea (pentru zonă) o luăm din pagina anunțului, o singură dată (cache).
 */
export async function fetchHomezz(cfg, cache, log) {
  const cutoff = Date.now() - cfg.maxAgeHours * 3600e3;
  const path = `/vanzare-apartamente/bucuresti-if/${cfg.rooms}-camere/pret-de-la-${cfg.price.min}-pana-la-${cfg.price.max}`;
  const q = new URLSearchParams({ redf: cfg.area.min, redt: cfg.area.max, reyf: cfg.minYear, order: 'data:descrescator' });

  const found = [];
  const seen = new Set();
  for (let page = 1; page <= cfg.maxPagesPerSource; page++) {
    if (page > 1) q.set('page', String(page)); else q.delete('page');
    const p = nextData(await fetchText(`${BASE}${path}?${q}`));
    const ads = p?.initialListings;
    if (!ads?.length) break;
    const markers = Object.fromEntries((p.listingMap?.markers || []).map(m => [m.id, m.location]));
    let recentOnPage = 0;
    for (const a of ads) {
      if (seen.has(a.id)) continue;
      seen.add(a.id);
      if (!a.is_promoted && a.listed_at * 1000 >= cutoff) recentOnPage++;
      const created = localDate(a.created_at);
      if (!created || created < cutoff) continue; // republicat, dar vechi
      found.push({ a, loc: markers[a.id] });
    }
    if (recentOnPage === 0) break;
  }

  const out = [];
  let fetched = 0;
  for (const { a, loc } of found) {
    const id = `homezz:${a.id}`;
    const url = `${BASE}${a.url}`;
    let d = cache[id];
    if (!d) {
      try {
        const dv = nextData(await fetchText(url))?.detailView?.descriptor;
        if (!dv?.ad) continue;
        d = {
          description: stripHtml(dv.ad.description).slice(0, 4000),
          sellerType: dv.ad.seller_type ?? null,
          lat: dv.map?.data?.lat != null ? +dv.map.data.lat : null,
          lon: dv.map?.data?.lng != null ? +dv.map.data.lng : null,
          radius: dv.map?.data?.radius != null ? +dv.map.data.radius : null,
          fetchedAt: Date.now(),
        };
        cache[id] = d;
        fetched++;
      } catch (e) {
        log(`  Homezz: nu am putut citi ${a.url}: ${e.message}`);
        continue;
      }
    }
    const sub = parseSubtitle(a.subtitle);
    const lat = d.lat ?? (loc?.lat != null ? +loc.lat : null);
    const lon = d.lon ?? (loc?.lng != null ? +loc.lng : null);
    out.push({
      id, source: 'Homezz', url,
      title: a.title,
      price: /€|eur/i.test(a.currency || '') ? parseNumber(a.price) : null,
      area: sub.area,
      rooms: cfg.rooms,
      floor: sub.floor, totalFloors: sub.totalFloors,
      year: sub.year ?? a.real_estate_year ?? null,
      underConstruction: false,
      isNewMarket: /nou/i.test(a.building_type || ''),
      lat, lon,
      coordsPrecise: false, // pinul de pe Homezz e aproximativ (rază ~500 m)
      coordsRadiusM: lat != null ? (d.radius || +loc?.radius || 500) : null,
      locationText: a.location || '',
      description: d.description,
      createdAt: localDate(a.created_at),
      isPrivate: d.sellerType === 1,
      seller: d.sellerType === 1 ? 'Proprietar' : '',
      image: a.images?.[0]?.url ?? null,
    });
  }
  log(`Homezz: ${out.length} anunțuri din ultimele ${cfg.maxAgeHours}h (${fetched} pagini de anunț citite)`);
  return out;
}

/** Prețul curent din pagina unui anunț Homezz (pentru anunțurile urmărite). */
export function homezzPrice(html) {
  const dv = nextData(html)?.detailView?.descriptor;
  const p = dv?.structured_data?.offer?.price ?? dv?.ad?.price;
  return p != null ? parseNumber(String(p).replace(/\.00$/, '')) : null;
}
