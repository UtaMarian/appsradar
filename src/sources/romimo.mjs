import { fetchText, parseNumber, stripHtml, decodeEntities, parseFromText } from '../util.mjs';

const BASE = 'https://www.romimo.ro';
const MONTHS = { ianuarie: 0, februarie: 1, martie: 2, aprilie: 3, mai: 4, iunie: 5, iulie: 6, august: 7, septembrie: 8, octombrie: 9, noiembrie: 10, decembrie: 11 };

/** "azi 18:43" / "ieri 06:21" / "12 decembrie" (fără an: anul curent, sau anul trecut dacă ar ieși în viitor) */
export function parseRomimoDate(s, now = new Date()) {
  const t = decodeEntities(String(s || '')).toLowerCase().trim();
  let m;
  if ((m = t.match(/\b(azi|ieri)\s*(\d{1,2}):(\d{2})/))) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), +m[2], +m[3]);
    if (m[1] === 'ieri') d.setDate(d.getDate() - 1);
    return d;
  }
  if ((m = t.match(/(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?/)) && m[2] in MONTHS) {
    let d = new Date(m[3] ? +m[3] : now.getFullYear(), MONTHS[m[2]], +m[1], 12);
    if (!m[3] && d - now > 2 * 86400e3) d = new Date(d.getFullYear() - 1, d.getMonth(), d.getDate(), 12);
    return d;
  }
  return null;
}

function parseCard(html) {
  const url = html.match(/window\.location\.href='([^']+)'/)?.[1] || html.match(/<h2 class="article-title">\s*<a href="([^"]+)"/)?.[1];
  const id = html.match(/\blocation="([^"]+)"/)?.[1] || url?.match(/\/([^/]+)\.html/)?.[1];
  if (!url || !id) return null;
  const priceText = decodeEntities(html.match(/class="article-price">([^<]*)</)?.[1] || '');
  return {
    id, url,
    promoted: /class="art-promoted"/.test(html),
    title: stripHtml(html.match(/<h2 class="article-title">[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/)?.[1] || ''),
    description: stripHtml(html.match(/<p class="article-description">([\s\S]*?)<\/p>/)?.[1] || ''),
    price: /eur/i.test(priceText) ? parseNumber(priceText) : null,
    plusVat: /tva/i.test(priceText),
    area: parseNumber(html.match(/\|\s*([\d.,]+)\s*m<sup>/)?.[1]),
    location: stripHtml(html.match(/<p class="article-location">[\s\S]*?<span>([\s\S]*?)<\/span>/)?.[1] || ''),
    date: parseRomimoDate(html.match(/<p class="article-date">[\s\S]*?<span>([^<]*)<\/span>/)?.[1]),
    image: html.match(/<img src="([^"]+)"/)?.[1] || null,
  };
}

function parseFloor(v) {
  const t = String(v || '').toLowerCase();
  if (!t) return null;
  if (/parter/.test(t)) return 0;
  if (/demisol|subsol/.test(t)) return -1;
  if (/mansard/.test(t)) return 'attic';
  const m = t.match(/(\d+)/);
  return m ? +m[1] : null;
}

/** Pagina anunțului: etaj, an, coordonate, descriere completă, tip vânzător. */
async function readDetail(url) {
  const html = await fetchText(url);
  if (!html) return null;
  const attrs = Object.fromEntries([...html.matchAll(/<div class="attribute-label">([\s\S]*?)<\/div>\s*<div class="attribute-value">([\s\S]*?)<\/div>/g)]
    .map(m => [stripHtml(m[1]).toLowerCase().replace(/\s+/g, ' ').trim(), stripHtml(m[2]).replace(/\s+/g, ' ').trim()]));
  let ld = null;
  try { ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1] || 'null'); } catch { /* fără date structurate */ }
  const lat = html.match(/var lat\s*=\s*([\d.]+)/)?.[1];
  const lng = html.match(/var lng\s*=\s*([\d.]+)/)?.[1];
  const total = (attrs['etaj'] || '').match(/\/\s*(\d+)/)?.[1];
  return {
    floor: parseFloor(attrs['etaj']),
    totalFloors: total ? +total : null,
    year: parseNumber(attrs['anul constructiei']) || null,
    area: parseNumber(attrs['suprafata utila']),
    lat: lat ? +lat : null, lon: lng ? +lng : null,
    description: stripHtml(decodeEntities(ld?.description || '')).slice(0, 4000),
    isPrivate: ld?.offers?.seller?.['@type'] === 'Person',
    seller: ld?.offers?.seller?.name || '',
    fetchedAt: Date.now(),
  };
}

/**
 * Romimo (aceeași platformă ca Publi24, deci aduce și anunțurile de acolo).
 * Prețul se filtrează în URL; restul local. Etajul/anul/coordonatele vin din pagina anunțului,
 * citită o singură dată (cache) și doar pentru anunțurile care se încadrează la preț și suprafață.
 */
export async function fetchRomimo(cfg, cache, log, ctx = {}) {
  const now = Date.now();
  const windowStart = now - cfg.maxAgeHours * 3600e3;
  const stopAt = ctx.since && ctx.since > windowStart ? ctx.since : windowStart;
  const maxPages = cfg.romimoMaxPages ?? 15;
  const maxDetails = cfg.romimoMaxDetailsPerRun ?? 60; // restul se citesc la rulările următoare
  const q = new URLSearchParams({
    minprice: cfg.price.min, maxprice: cfg.price.max,
    minlivingspace: cfg.area.min, maxlivingspace: cfg.area.max, minyearofbuilding: cfg.minYear,
  });
  const base = `${BASE}/apartamente/apartamente-${cfg.rooms}-camere/vanzare/bucuresti/`;

  const cards = [];
  const seen = new Set();
  let pages = 0;
  for (let page = 1; page <= maxPages; page++) {
    if (page > 1) q.set('pag', String(page));
    const html = await fetchText(`${base}?${q}`);
    pages++;
    const list = (html || '').split('<div class="article-item').slice(1).map(parseCard).filter(Boolean);
    if (!list.length) break;
    let recent = 0;
    for (const c of list) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      if (!c.promoted && c.date && c.date >= stopAt) recent++;
      if (!c.date || c.date < windowStart) continue;
      cards.push(c);
    }
    if (recent === 0) break;
  }

  const out = [];
  let fetched = 0, deferred = 0;
  for (const c of cards) {
    // pre-filtru ieftin, ca să nu citim pagini inutile
    if (!c.price || c.price < cfg.price.min || c.price > cfg.price.max) continue;
    if (c.area && (c.area < cfg.area.min || c.area > cfg.area.max)) continue;
    const years = parseFromText(`${c.title}. ${c.description}`).years;
    if (years.length && Math.max(...years) < cfg.minYear) continue;

    const id = `romimo:${c.id}`;
    let d = cache[id];
    if (!d) {
      if (fetched >= maxDetails) { deferred++; continue; }
      try {
        d = await readDetail(c.url);
        fetched++;
        if (!d) continue;
        cache[id] = d;
      } catch (e) {
        log(`  Romimo: nu am putut citi ${c.url}: ${e.message}`);
        continue;
      }
    }
    out.push({
      id, source: 'Romimo', url: c.url,
      title: c.title, price: c.price, area: d.area || c.area, rooms: cfg.rooms,
      floor: d.floor, totalFloors: d.totalFloors, year: d.year, underConstruction: false,
      lat: d.lat, lon: d.lon,
      coordsPrecise: false, // pinul nu e garantat exact (uneori e centrul sectorului)
      coordsRadiusM: d.lat != null ? 700 : null,
      locationText: c.location,
      description: d.description || c.description,
      createdAt: c.date,
      isPrivate: d.isPrivate, seller: d.isPrivate ? 'Proprietar' : d.seller,
      image: c.image,
      ...(c.plusVat ? { warnings: ['preț + TVA'] } : {}),
    });
  }
  log(`Romimo: ${out.length} anunțuri (${pages} pagini de listă, ${fetched} pagini de anunț citite${deferred ? `, ${deferred} amânate pentru rularea următoare` : ''})`);
  return out;
}

/** Prețul curent din pagina unui anunț Romimo; null dacă anunțul nu mai e disponibil. */
export function romimoPrice(html) {
  try {
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1] || 'null');
    if (ld?.offers?.availability && !/InStock/i.test(ld.offers.availability)) return { gone: true };
    if (ld?.offers?.priceCurrency === 'EUR' && ld.offers.price) return { price: parseNumber(String(ld.offers.price).replace(/\.00$/, '')) };
  } catch { /* cade pe null */ }
  return { price: null };
}
