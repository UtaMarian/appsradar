import { normalize, parseFromText } from './util.mjs';
import { distanceM, nearestStation, stationByName } from './metro.mjs';

/** Pregătește regulile de zonă din config (regex-uri + coordonate pentru stațiile "doar lângă metrou"). */
export function compileRules(cfg) {
  const zones = cfg.zones.map(z => ({ ...z, res: z.keywords.map(k => new RegExp(k, 'i')) }));
  const metro = cfg.metroOnlyStations.map(s => {
    const st = stationByName(s.name);
    if (!st) throw new Error(`Stația de metrou "${s.name}" nu există în src/metro.mjs`);
    return { ...s, lat: st.lat, lon: st.lon, res: s.keywords.map(k => new RegExp(k, 'i')) };
  });
  const textOnlyExclude = (cfg.metroTextOnlyExclude || []).map(k => new RegExp(k, 'i'));
  return { zones, metro, textOnlyExclude };
}

/** Câte minute până la metrou declară anunțul, ex. "5 min de metrou", "la 3 minute de metrou Titan". */
function declaredMetroMinutes(text) {
  const m = text.match(/(\d{1,2})\s*(?:-\s*\d{1,2}\s*)?min\w*\s*(?:de mers\s*)?(?:pe jos\s*)?(?:de|pana la|fata de|la)?\s*(?:statia de\s*)?metrou/);
  return m ? +m[1] : null;
}

function textMentionsStationNearMetro(text, station) {
  // numele stației legat de "metrou" în aceeași propoziție scurtă: "metrou Titan", "Titan metrou", "stația de metrou Dristor"
  for (const re of station.res) {
    const src = re.source;
    const near = new RegExp(`metrou\\w*\\W{1,4}(?:statia\\W+)?(?:\\w+\\W+){0,1}${src}|${src}\\W{1,4}(?:\\w+\\W+){0,1}metrou`, 'i');
    if (near.test(text)) return true;
  }
  return false;
}

/**
 * Verifică zona. Returnează {ok, zone, how, warnings[], reason}.
 *  - coordonate precise -> decid coordonatele (cerc de zonă sau max N m de stație)
 *  - coordonate aproximative -> doar elimină ce e clar departe; zona se ia din text
 *  - fără coordonate -> zona se ia din text (marcat "de verificat")
 */
export function checkLocation(l, rules, cfg) {
  const text = normalize(`${l.title} | ${l.locationText} | ${l.description}`);
  const titleLoc = normalize(`${l.title} | ${l.locationText}`);
  const warnings = [];
  const maxM = cfg.metroMaxMeters;

  const geoMatch = (lat, lon, slack = 0) => {
    for (const z of rules.zones)
      for (const [clat, clon, r] of z.circles)
        if (distanceM(lat, lon, clat, clon) <= r + slack) return { zone: z.name };
    for (const s of rules.metro) {
      const d = distanceM(lat, lon, s.lat, s.lon);
      if (d <= maxM + slack) return { zone: `lângă metrou ${s.name}`, metroD: d };
    }
    return null;
  };

  if (l.lat != null && l.coordsPrecise) {
    const g = geoMatch(l.lat, l.lon);
    if (!g) return { ok: false, reason: 'în afara zonelor (după coordonate)' };
    return { ok: true, zone: g.zone, how: 'hartă', warnings };
  }
  if (l.lat != null && l.coordsRadiusM != null) {
    if (!geoMatch(l.lat, l.lon, l.coordsRadiusM + 300)) return { ok: false, reason: 'departe de zone (coordonate aproximative)' };
  }

  // Zone de cartier: întâi în titlu/localizare, apoi în descriere
  for (const where of [titleLoc, text]) {
    for (const z of rules.zones) {
      if (z.res.some(re => re.test(where))) {
        if (z.textOnlyWarning) warnings.push(z.textOnlyWarning);
        warnings.push('zona dedusă din text, fără hartă');
        return { ok: true, zone: z.name, how: 'text', warnings };
      }
    }
  }

  // Stații "doar lângă metrou": trebuie menționat metroul + stația; minutele declarate trebuie să fie mici
  const far = rules.textOnlyExclude.find(re => re.test(text));
  for (const s of rules.metro) {
    const metroD = l.metroDistanceM;
    if (!textMentionsStationNearMetro(text, s)) continue;
    if (metroD != null && metroD > maxM) return { ok: false, reason: `metrou la ${Math.round(metroD)} m` };
    if (far && metroD == null) return { ok: false, reason: `menționează „${far.source}”, fără hartă care să confirme ≤${maxM} m` };
    const mins = declaredMetroMinutes(text);
    if (mins != null && mins > Math.ceil(maxM / 80)) return { ok: false, reason: `${mins} min până la metrou` };
    warnings.push(metroD != null ? `metrou la ~${Math.round(metroD)} m` : `distanța până la metrou ${s.name} nu e confirmată`);
    return { ok: true, zone: `lângă metrou ${s.name}`, how: 'text', warnings };
  }
  return { ok: false, reason: 'nicio zonă dorită' };
}

/** Etaj intermediar: fără parter/demisol/mansardă/ultimul etaj. */
export function checkFloor(l, cfg) {
  const fromText = parseFromText(`${l.title}. ${l.description}`);
  let floor = l.floor ?? fromText.floor;
  let total = l.totalFloors ?? fromText.totalFloors;
  const warnings = [];
  const f = cfg.floor;

  if (floor === 'attic' && f.excludeAttic) return { ok: false, reason: 'mansardă' };
  if (floor === -1 && f.excludeBasement) return { ok: false, reason: 'demisol/subsol' };
  if (floor === 0 && f.excludeGround) return { ok: false, reason: 'parter' };
  if (f.excludeLast) {
    if (fromText.isLast) return { ok: false, reason: 'ultimul etaj (din text)' };
    if (typeof floor === 'number' && total && floor >= total) return { ok: false, reason: `ultimul etaj (${floor}/${total})` };
  }
  if (floor == null) warnings.push('etaj nespecificat');
  else if (!total) {
    if (!f.keepIfTotalFloorsUnknown) return { ok: false, reason: 'nr. total de etaje necunoscut' };
    warnings.push('nu știu dacă e ultimul etaj');
  }
  return { ok: true, floor, total, warnings };
}

/** Bloc din minYear încoace (sau în construcție). */
export function checkYear(l, cfg) {
  const t = parseFromText(`${l.title}. ${l.description}`);
  const under = l.underConstruction || t.underConstruction;
  let year = l.year;
  if (!year && t.years.length) {
    const recent = t.years.filter(y => y >= cfg.minYear);
    year = recent.length ? Math.max(...recent) : Math.max(...t.years);
  }
  if (year && year < cfg.minYear) return { ok: false, reason: `bloc din ${year}` };
  if (l.yearBucket && /inainte|before|19\d\d/.test(l.yearBucket)) return { ok: false, reason: `an construcție: ${l.yearBucket}` };
  if (!year) {
    if (under && cfg.acceptUnderConstruction) return { ok: true, year: null, under: true, warnings: [] };
    if (l.isNewMarket) return { ok: true, year: null, under, warnings: ['an nespecificat (piață primară)'] };
    if (cfg.keepUnknownYearIfLooksNew && t.looksNew) return { ok: true, year: null, under, warnings: ['an nespecificat, pare bloc nou'] };
    return { ok: false, reason: 'anul construcției necunoscut' };
  }
  if (under && !cfg.acceptUnderConstruction) return { ok: false, reason: 'în construcție' };
  return { ok: true, year, under, warnings: [] };
}

export function checkBasics(l, cfg) {
  if (!l.price) return { ok: false, reason: 'fără preț în EUR' };
  if (l.price < cfg.price.min || l.price > cfg.price.max) return { ok: false, reason: `preț ${l.price}` };
  if (!l.area) return { ok: false, reason: 'fără suprafață' };
  if (l.area < cfg.area.min || l.area > cfg.area.max) return { ok: false, reason: `suprafață ${l.area}` };
  const age = Date.now() - l.createdAt.getTime();
  if (!(age <= cfg.maxAgeHours * 3600e3)) return { ok: false, reason: 'mai vechi de fereastra de timp' };
  return { ok: true };
}

/** Aplică toate filtrele; completează câmpurile calculate pe anunț. */
export function evaluate(l, rules, cfg) {
  const checks = [() => checkBasics(l, cfg), () => checkYear(l, cfg), () => checkFloor(l, cfg), () => checkLocation(l, rules, cfg)];
  for (const check of checks) {
    const r = check();
    if (!r.ok) return { ok: false, reason: r.reason };
    if (r.zone) { l.zone = r.zone; l.locationHow = r.how; }
    if ('floor' in r) { l.floor = r.floor; l.totalFloors = r.total ?? l.totalFloors; }
    if ('year' in r) { l.year = r.year ?? l.year; l.underConstruction = !!r.under; }
    if (r.warnings) (l.warnings ||= []).push(...r.warnings);
  }
  if (l.lat != null && l.coordsPrecise) l.nearestMetro = nearestStation(l.lat, l.lon);
  else if (l.metroDistanceM != null) l.nearestMetro = { name: '', distance: l.metroDistanceM };
  l.pricePerSqm = Math.round(l.price / l.area);
  return { ok: true };
}
