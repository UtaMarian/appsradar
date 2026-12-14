// Urmărirea prețului pentru anunțurile din lista „Urmărite”.
// Istoricul stă în data/prices.json (separat de watchlist.json, pe care îl editează interfața web).
import fs from 'node:fs';
import path from 'node:path';
import { fetchPage, parseNumber, decodeEntities } from './util.mjs';
import { homezzPrice } from './sources/homezz.mjs';
import { anuntulPrice } from './sources/anuntul.mjs';
import { romimoPrice } from './sources/romimo.mjs';

const readJson = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return def; } };
const writeJson = (f, v) => { fs.writeFileSync(f + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(f + '.tmp', f); };

const INACTIVE = ['respins', 'cumpărat'];

/** Citește pagina anunțului: {gone: true} dacă a dispărut, altfel {price} (price null = nu l-am putut citi). */
export async function readListingPrice(url) {
  const res = await fetchPage(url);
  if (res.text == null) return { gone: true };
  const html = res.text;
  const host = new URL(url).hostname;
  const finalPath = new URL(res.url || url).pathname;

  if (host.includes('storia.ro')) {
    const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    const ad = m && JSON.parse(m[1]).props?.pageProps?.ad;
    if (!ad) return { price: null };
    if (ad.status && ad.status !== 'active') return { gone: true };
    if (ad.shouldShowExpiredAdPage) return { gone: true };
    const p = ad.target?.Price ?? ad.characteristics?.find(c => c.key === 'price' && c.currency === 'EUR')?.value;
    return { price: p != null ? +p : null };
  }
  if (host.includes('olx.ro')) {
    const m = html.match(/window\.__PRERENDERED_STATE__\s*=\s*("(?:[^"\\]|\\.)*")/);
    const ad = m && JSON.parse(JSON.parse(m[1]))?.ad?.ad;
    if (!ad) return { price: null };
    if (ad.isActive === false || (ad.status && ad.status !== 'active')) return { gone: true };
    const rp = ad.price?.regularPrice;
    if (rp?.currencyCode === 'EUR') return { price: rp.value };
    return { price: /€/.test(ad.price?.displayValue || '') ? parseNumber(ad.price.displayValue) : null };
  }
  if (host.includes('imoradar24.ro')) {
    if (!finalPath.startsWith('/oferta/')) return { gone: true }; // anunțurile șterse redirecționează spre prima pagină
    const m = html.match(/data-page="([^"]*)"/);
    const j = m && JSON.parse(decodeEntities(m[1]));
    const p = j?.props?.sections?.find(s => s?.data?.price?.price)?.data.price.price;
    return { price: p ? parseNumber(p) : null };
  }
  if (host.includes('homezz.ro')) {
    if (!finalPath.endsWith('.html')) return { gone: true };
    return { price: homezzPrice(html) };
  }
  if (host.includes('anuntul.ro')) {
    if (!finalPath.startsWith('/anunt-')) return { gone: true };
    return { price: anuntulPrice(html) };
  }
  if (host.includes('romimo.ro')) {
    if (!finalPath.includes('/anunt/')) return { gone: true };
    return romimoPrice(html);
  }
  // alt site: prețul din datele structurate (schema.org), dacă există
  const m = html.match(/"price"\s*:\s*"?([\d.]+)"?\s*,\s*"priceCurrency"\s*:\s*"EUR"/);
  return { price: m ? parseNumber(m[1].replace(/\.00$/, '')) : null };
}

/**
 * Verifică anunțurile urmărite. Folosește prețul din rularea curentă dacă anunțul a fost colectat,
 * altfel citește pagina (cel mult o dată la `checkEveryHours`, sau mereu cu force).
 * Întoarce schimbările: [{id, title, url, image, type: 'pret'|'disparut'|'revenit', old, new}]
 */
export async function checkWatched({ dataDir, all = [], cfg = {}, log = console.log, force = false, onlyId = null }) {
  const watch = readJson(path.join(dataDir, 'watchlist.json'), {});
  const pricesPath = path.join(dataDir, 'prices.json');
  const prices = readJson(pricesPath, {});
  const everyMs = (cfg.watch?.checkEveryHours ?? 4) * 3600e3;
  const minChange = cfg.watch?.minPriceChange ?? 500; // € — sub prag nu alertăm
  const collected = new Map(all.map(l => [l.id, l]));
  const changes = [];
  let checked = 0;

  for (const w of Object.values(watch)) {
    if (onlyId && w.id !== onlyId) continue;
    const l = w.listing || {};
    if (!l.url || l.source === 'manual' || INACTIVE.includes(w.status)) continue;
    const p = prices[w.id] ||= { history: [], state: 'activ' };
    if (!p.history.length && l.price) p.history.push({ at: w.addedAt || new Date().toISOString(), price: l.price });
    const last = p.history.at(-1)?.price ?? null;

    let result = null;
    const here = collected.get(w.id);
    if (here?.price) result = { price: here.price };
    else if (force || !p.lastChecked || Date.now() - new Date(p.lastChecked) > everyMs) {
      try {
        result = await readListingPrice(l.url);
        checked++;
      } catch (e) {
        p.lastError = e.message;
        p.lastChecked = new Date().toISOString();
        continue;
      }
    }
    if (!result) continue;
    p.lastChecked = new Date().toISOString();
    delete p.lastError;
    const base = { id: w.id, title: l.title, url: l.url, image: l.image };

    if (result.gone) {
      if (p.state !== 'dispărut') {
        p.state = 'dispărut';
        p.goneAt = p.lastChecked;
        changes.push({ ...base, type: 'disparut', old: last });
      }
      continue;
    }
    if (p.state === 'dispărut') {
      p.state = 'activ';
      delete p.goneAt;
      changes.push({ ...base, type: 'revenit', new: result.price });
    }
    if (result.price && last != null && Math.abs(result.price - last) >= minChange) {
      p.history.push({ at: p.lastChecked, price: result.price });
      changes.push({ ...base, type: 'pret', old: last, new: result.price });
    } else if (result.price && last == null) {
      p.history.push({ at: p.lastChecked, price: result.price });
    }
  }

  // curățenie: istoricul anunțurilor scoase din urmărite
  for (const id of Object.keys(prices)) if (!watch[id]) delete prices[id];
  writeJson(pricesPath, prices);
  if (checked || changes.length) log(`Urmărite: ${checked} pagini verificate, ${changes.length} schimbări`);
  return changes;
}
