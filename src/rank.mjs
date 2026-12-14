import { normalize } from './util.mjs';
import { distanceM } from './metro.mjs';

const words = s => new Set(normalize(s).split(/[^a-z0-9]+/).filter(w => w.length > 2));
function jaccard(a, b) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Semnătură pentru a recunoaște același apartament în zilele următoare (reposturi, alte agenții). */
export function signature(l) {
  return `${Math.round(l.area)}|${Math.round(l.price / 2000)}|${l.zone}`;
}

export function isSameApartment(a, b) {
  if (Math.abs(a.area - b.area) > 1.0) return false;
  if (Math.abs(a.price - b.price) / Math.max(a.price, b.price) > 0.02) return false;
  if (a.coordsPrecise && b.coordsPrecise && a.lat != null && b.lat != null) return distanceM(a.lat, a.lon, b.lat, b.lon) < 350;
  return a.zone === b.zone || jaccard(a.title, b.title) >= 0.5;
}

const infoScore = l => (l.coordsPrecise ? 4 : 0) + (l.year ? 2 : 0) + (l.totalFloors ? 2 : 0) + (l.description?.length > 300 ? 1 : 0);

/** Elimină duplicatele între site-uri; păstrează anunțul cu cele mai multe informații, cu linkuri spre celelalte. */
export function dedupe(list) {
  const groups = [];
  for (const l of list) {
    const g = groups.find(g => isSameApartment(g[0], l));
    if (g) g.push(l); else groups.push([l]);
  }
  return groups.map(g => {
    g.sort((a, b) => infoScore(b) - infoScore(a));
    const [main, ...rest] = g;
    main.alsoOn = rest.map(r => ({ id: r.id, source: r.source, url: r.url, price: r.price }));
    main.createdAt = new Date(Math.min(...g.map(x => x.createdAt.getTime())));
    main.isPrivate = g.some(x => x.isPrivate);
    return main;
  });
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
}

/**
 * Scor 0-100, cu explicații:
 *  preț/m² față de mediana anunțurilor de azi (35), zonă confirmată pe hartă (15),
 *  aproape de metrou (10), bloc nou (15), date complete despre etaj (5), proprietar direct (5),
 *  cât de proaspăt e anunțul (10), suprafață generoasă (5).
 */
export function score(list, cfg) {
  const med = median(list.map(l => l.pricePerSqm));
  for (const l of list) {
    const why = [];
    let s = 0;
    const rel = med ? (med - l.pricePerSqm) / med : 0;
    const p = Math.max(0, Math.min(35, 17.5 + rel * 120));
    s += p;
    if (rel >= 0.05) why.push(`€/m² cu ${Math.round(rel * 100)}% sub mediană`);
    else if (rel <= -0.05) why.push(`€/m² cu ${Math.round(-rel * 100)}% peste mediană`);

    s += l.locationHow === 'hartă' ? 15 : 5;

    const md = l.nearestMetro?.distance;
    if (md != null) {
      if (md <= 500) { s += 10; why.push(`metrou la ${Math.round(md / 10) * 10} m`); }
      else if (md <= 800) s += 6;
      else if (md <= 1200) s += 3;
    }

    if (l.underConstruction || (l.year && l.year >= 2022)) { s += 15; }
    else if (l.year >= 2018) s += 11;
    else if (l.year >= 2014) s += 8;
    else if (l.year >= cfg.minYear) s += 5;
    else s += 5;

    if (typeof l.floor === 'number' && l.totalFloors) s += 5;
    if (l.isPrivate) { s += 5; why.push('proprietar direct'); }

    const ageH = (Date.now() - l.createdAt.getTime()) / 3600e3;
    s += ageH <= 24 ? 10 : ageH <= 48 ? 6 : 3;

    const areaSpan = cfg.area.max - cfg.area.min || 1;
    s += Math.max(0, Math.min(5, ((l.area - cfg.area.min) / areaSpan) * 5));

    l.score = Math.round(s);
    l.scoreWhy = why;
  }
  list.sort((a, b) => b.score - a.score || b.createdAt - a.createdAt);
  return med;
}
