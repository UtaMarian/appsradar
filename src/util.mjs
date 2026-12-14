const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

export const sleep = ms => new Promise(r => setTimeout(r, ms));

let lastRequest = 0;
let delayMs = 1200;
export function setRequestDelay(ms) { delayMs = ms; }

/**
 * GET cu pauză între cereri (ca să nu încărcăm site-urile) și 2 reîncercări.
 * Întoarce {status, url (după redirecționări), text}; 404/410 -> text null.
 */
export async function fetchPage(url) {
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    const wait = lastRequest + delayMs - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequest = Date.now();
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, 'Accept-Language': 'ro-RO,ro;q=0.9,en;q=0.8', Accept: 'text/html,application/json' },
        signal: AbortSignal.timeout(30000),
      });
      if (res.status === 404 || res.status === 410) return { status: res.status, url: res.url, text: null };
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { status: res.status, url: res.url, text: await res.text() };
    } catch (e) {
      lastErr = e;
      await sleep(2000 * (attempt + 1));
    }
  }
  throw new Error(`${url}: ${lastErr?.message}`);
}

export async function fetchText(url) {
  return (await fetchPage(url)).text;
}

/** Text fără diacritice, litere mici, spații normalizate. */
export function normalize(s) {
  return String(s ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

const NAMED = { nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', acirc: 'â', Acirc: 'Â', icirc: 'î', Icirc: 'Î',
  abreve: 'ă', Abreve: 'Ă', scedil: 'ş', Scedil: 'Ş', tcedil: 'ţ', Tcedil: 'Ţ', euro: '€', ndash: '–', mdash: '—', bull: '•',
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '„', bdquo: '„', hellip: '…', sup2: '²', deg: '°' };

export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, g) => {
    if (g[0] === '#') {
      const code = g[1] === 'x' || g[1] === 'X' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return NAMED[g] ?? m;
  });
}

export function stripHtml(s) {
  return decodeEntities(String(s ?? '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ').trim();
}

/** "119.200 €" -> 119200 ; "51,23 mp" -> 51.23 */
export function parseNumber(s) {
  if (s == null) return null;
  if (typeof s === 'number') return s;
  const m = String(s).replace(/\s/g, '').match(/\d[\d.,]*/);
  if (!m) return null;
  let t = m[0];
  if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else t = t.replace(/[.,]/g, '');
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : null;
}

/**
 * Extrage din text: etajul, numărul total de etaje (din "etaj 3/8", "P+8", "S+P+4+R"),
 * dacă e ultimul etaj, anul construcției și semne că e bloc nou.
 */
export function parseFromText(rawText) {
  const t = normalize(rawText);
  const out = { floor: null, totalFloors: null, isLast: false, years: [], looksNew: false, underConstruction: false };

  let m = t.match(/\b(?:etaj(?:ul)?|et\.?)\s*(\d{1,2})\s*(?:\/|din)\s*(\d{1,2})\b/);
  if (m) { out.floor = +m[1]; out.totalFloors = +m[2]; }
  if (out.floor == null) {
    m = t.match(/\b(?:etaj(?:ul)?|et\.)\s*(\d{1,2})\b/) || t.match(/\b(?:situat|amplasat|aflat)\w*\s+la\s+etajul\s+(\d{1,2})\b/);
    if (m) out.floor = +m[1];
    else if (/\b(?:situat|amplasat|aflat|este)\w*\s+la\s+parter\b|\bapartament\w*\s+(?:de\s+)?la\s+parter\b/.test(t)) out.floor = 0;
    else if (/\bparter\b(?!\s*(?:\+|si|cu|inalt|comercial))/.test(t) && !/\bp\s*\+/.test(t)) out.floor = 0;
  }
  if (out.totalFloors == null) {
    m = t.match(/\b(?:[sd]\s*\+\s*)?p\s*\+\s*(\d{1,2})\s*(?:e\b)?\s*(\+\s*(?:r|m|er|etaj retras|mansarda|pod))?/);
    if (m) out.totalFloors = +m[1] + (m[2] ? 1 : 0);
  }
  if (/\bultimul etaj\b|\bultim etaj\b|\bla ultimul\b/.test(t) && !/\bpenultim/.test(t)) out.isLast = true;
  if (/\bdemisol\b|\bsubsol\b/.test(t) && /\b(?:situat|amplasat|aflat|este)\w*\s+(?:la|in)\s+(?:demisol|subsol)/.test(t)) out.floor = -1;
  if (/\b(?:situat|amplasat|aflat)\w*\s+la\s+mansarda\b/.test(t)) out.floor = 'attic';

  const yearRe = /\b(?:bloc|imobil|ansamblu|constru\w*|finaliz\w*|recepti\w*|predare|an(?:ul)?|edificat|livrare)\b[^\d.!?\n]{0,25}\b(19[5-9]\d|20[0-3]\d)\b|\b(19[5-9]\d|20[0-3]\d)\b[^\d.!?\n]{0,12}\b(?:bloc|constructie|finalizat)/g;
  for (const ym of t.matchAll(yearRe)) out.years.push(+(ym[1] || ym[2]));

  out.underConstruction = /\bin (?:curs de )?constructie\b|\bpredare\b|\blivrare\b|\bfaza de (?:executie|proiect)\b|\boff[- ]plan\b|\bin executie\b/.test(t);
  out.looksNew = out.underConstruction ||
    /\bbloc nou\b|\bconstructie noua\b|\bimobil nou\b|\bansamblu\b|\bdezvoltator\b|\bdirect de la dezvoltator\b|\bcomision 0\b|\b0% comision\b|\btva\b|\bproiect rezidential\b|\bfinalizat\b|\bbloc (?:modern|boutique)\b|\bnou[- ]?construit/.test(t);
  return out;
}

export function relativeAgeToDate(label, now = new Date()) {
  const t = normalize(label);
  let m;
  if (!t) return null;
  if (t.startsWith('azi') || /acum|minut|secund/.test(t)) return now;
  if ((m = t.match(/(\d+)\s*or/))) return new Date(now - +m[1] * 3600e3);
  if (t.startsWith('ieri')) return new Date(now - 24 * 3600e3);
  if ((m = t.match(/(\d+)\s*zi/))) return new Date(now - +m[1] * 86400e3);
  if ((m = t.match(/(\d+)\s*saptam/))) return new Date(now - +m[1] * 7 * 86400e3);
  if ((m = t.match(/(\d{1,2})[-./](\d{1,2})[-./](\d{4})/))) return new Date(+m[3], +m[2] - 1, +m[1], 12);
  return null;
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
