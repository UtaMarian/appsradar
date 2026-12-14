import { fetchText, parseNumber, stripHtml, decodeEntities } from '../util.mjs';

const BASE = 'https://www.anuntul.ro';
const ROOMS_SLUG = { 1: 'garsoniere', 2: 'apartamente-2-camere', 3: 'apartamente-3-camere', 4: 'apartamente-4-camere' };
const MONTHS = { ianuarie: 0, februarie: 1, martie: 2, aprilie: 3, mai: 4, iunie: 5, iulie: 6, august: 7, septembrie: 8, octombrie: 9, noiembrie: 10, decembrie: 11 };

/** "azi; 18:36" / "ieri; 09:10" / "10 Decembrie '26" -> Date */
export function parseAnuntulDate(s, now = new Date()) {
  const t = decodeEntities(String(s || '')).toLowerCase().trim();
  let m;
  if ((m = t.match(/\b(azi|ieri)\s*;?\s*(\d{1,2}):(\d{2})/))) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), +m[2], +m[3]);
    if (m[1] === 'ieri') d.setDate(d.getDate() - 1);
    return d;
  }
  if ((m = t.match(/(\d{1,2})\s+([a-z]+)\s+'?(\d{2,4})/)) && m[2] in MONTHS) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return new Date(y, MONTHS[m[2]], +m[1], 12);
  }
  return null;
}

function parseCard(html) {
  const id = html.match(/^(\d+)/)?.[1];
  const link = html.match(/<div class="card-title[^>]*>\s*<a[^>]*href="([^"#]+)[^"]*"[^>]*>([\s\S]*?)<\/a>/);
  if (!id || !link) return null;
  const priceText = stripHtml(html.match(/<div class="card-text[^"]*">([\s\S]*?)<\/div>/)?.[1] || '');
  const desc = stripHtml(html.match(/<p class="[^"]*mb-0">([\s\S]*?)<\/p>/)?.[1] || '');
  const tags = [...html.matchAll(/<i class="fa-solid fa-circle[^"]*"><\/i>\s*([^<]+)/g)].map(m => decodeEntities(m[1]).trim());
  const tag = re => tags.map(x => x.match(re)).find(Boolean);
  const floorTag = tag(/^etaj\s+(parter|demisol|mansard\S*|\d+)(?:\s+din\s+(\d+))?/i);
  const floorRaw = floorTag?.[1]?.toLowerCase();
  const img = html.match(/<img src="([^"]+)"/)?.[1];
  const date = html.match(/<span class="float-end[^>]*>([\s\S]*?)<\/span>/)?.[1];
  return {
    id, url: `${BASE}${link[1].trim()}`,
    title: stripHtml(link[2]),
    price: /€|eur/i.test(priceText) ? parseNumber(priceText) : null,
    area: tag(/^suprafata\s+([\d.,]+)/i) ? parseNumber(tag(/^suprafata\s+([\d.,]+)/i)[1]) : null,
    year: tag(/^an\s+(\d{4})/i) ? +tag(/^an\s+(\d{4})/i)[1] : null,
    floor: floorRaw == null ? null : /parter/.test(floorRaw) ? 0 : /demisol/.test(floorRaw) ? -1 : /mansard/.test(floorRaw) ? 'attic' : +floorRaw,
    totalFloors: floorTag?.[2] ? +floorTag[2] : null,
    description: desc,
    image: img ? (img.startsWith('//') ? `https:${img}` : img) : null,
    date: parseAnuntulDate(stripHtml(date || '').replace(/^[^,]*,\s*/, '')),
  };
}

/**
 * Anuntul.ro: fără filtre în URL, așa că citim lista (cele mai noi întâi) până trecem de fereastra de timp
 * și filtrăm local. Data din listă e a ultimei reactualizări (agențiile reactualizează zilnic),
 * deci anunțurile deja văzute se recunosc după istoricul radarului.
 */
export async function fetchAnuntul(cfg, _cache, log, ctx = {}) {
  const now = Date.now();
  // la rulările dese (alerte) ne oprim la ultima rulare reușită, nu la toată fereastra de timp
  const windowStart = now - cfg.maxAgeHours * 3600e3;
  const stopAt = ctx.since && ctx.since > windowStart ? ctx.since : windowStart;
  const maxPages = cfg.anuntulMaxPages ?? 15;
  const base = `${BASE}/anunturi-imobiliare-vanzari/${ROOMS_SLUG[cfg.rooms] || ROOMS_SLUG[2]}/bucuresti`;

  const out = [];
  const seen = new Set();
  let pages = 0;
  for (let page = 1; page <= maxPages; page++) {
    const html = await fetchText(page > 1 ? `${base}?page=${page}` : base);
    pages++;
    const cards = (html || '').split('<div id="aid-').slice(1).map(parseCard).filter(Boolean);
    if (!cards.length) break;
    let recent = 0;
    for (const c of cards) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      if (!c.date || c.date < windowStart) continue;
      if (c.date >= stopAt) recent++;
      out.push({
        id: `anuntul:${c.id}`, source: 'Anuntul.ro', url: c.url,
        title: c.title, price: c.price, area: c.area, rooms: cfg.rooms,
        floor: c.floor, totalFloors: c.totalFloors, year: c.year, underConstruction: false,
        lat: null, lon: null, coordsPrecise: false, coordsRadiusM: null,
        locationText: 'București', description: c.description,
        createdAt: c.date, isPrivate: false, seller: '', image: c.image,
      });
    }
    if (recent === 0) break;
  }
  log(`Anuntul.ro: ${out.length} anunțuri (${pages} pagini citite)`);
  return out;
}

/** Prețul curent din pagina unui anunț Anuntul.ro. */
export function anuntulPrice(html) {
  const m = html.match(/"price"\s*:\s*"?([\d.]+)"?/) || html.match(/class="[^"]*text-red-at[^"]*"[^>]*>\s*([\d.\s]+)\s*€/);
  return m ? parseNumber(m[1].replace(/\.00$/, '')) : null;
}
