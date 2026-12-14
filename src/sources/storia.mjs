import { fetchText, stripHtml } from '../util.mjs';

const BASE = 'https://www.storia.ro';

function nextData(html) {
  const m = html?.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  return m ? JSON.parse(m[1]).props.pageProps : null;
}

const FLOOR_MAP = { ground_floor: 0, cellar: -1, garret: 'attic', floor_higher_10: 11 };
function parseStoriaFloor(v) {
  if (!v) return null;
  if (v in FLOOR_MAP) return FLOOR_MAP[v];
  const m = v.match(/floor_(\d+)/);
  return m ? +m[1] : null;
}
const LIST_FLOOR = { GROUND: 0, CELLAR: -1, GARRET: 'attic', FIRST: 1, SECOND: 2, THIRD: 3, FOURTH: 4, FIFTH: 5, SIXTH: 6, SEVENTH: 7, EIGHTH: 8, NINTH: 9, TENTH: 10, ABOVE_TENTH: 11 };

/**
 * Storia: lista are filtre în URL (preț, suprafață, an >= minYear, ultimele N zile).
 * Pentru coordonate, etaj total și an citim pagina fiecărui anunț (o singură dată; apoi din cache).
 */
export async function fetchStoria(cfg, cache, log) {
  const days = Math.max(1, Math.ceil(cfg.maxAgeHours / 24));
  const params = new URLSearchParams({
    roomsNumber: '[TWO]',
    priceMin: cfg.price.min, priceMax: cfg.price.max,
    areaMin: cfg.area.min, areaMax: cfg.area.max,
    buildYearMin: cfg.minYear,
    daysSinceCreated: String(days),
    by: 'LATEST', direction: 'DESC', limit: '72',
  });
  if (cfg.rooms !== 2) params.set('roomsNumber', `[${['ONE', 'TWO', 'THREE', 'FOUR'][cfg.rooms - 1]}]`);

  const items = [];
  for (let page = 1; page <= cfg.maxPagesPerSource; page++) {
    params.set('page', String(page));
    const p = nextData(await fetchText(`${BASE}/ro/rezultate/vanzare/apartament/bucuresti?${params}`));
    const sa = p?.data?.searchAds;
    if (!sa?.items?.length) break;
    items.push(...sa.items);
    if (page >= sa.pagination.totalPages) break;
  }
  log(`Storia: ${items.length} anunțuri în listă`);

  const out = [];
  let fetched = 0;
  for (const it of items) {
    if (!it.totalPrice?.value) continue;
    const id = `storia:${it.id}`;
    let d = cache[id];
    if (!d) {
      try {
        const p = nextData(await fetchText(`${BASE}/ro/oferta/${it.slug}`));
        const ad = p?.ad;
        if (!ad) continue;
        const ch = Object.fromEntries((ad.characteristics || []).map(c => [c.key, c.value]));
        const loc = ad.location || {};
        d = {
          lat: loc.coordinates?.latitude ?? null,
          lon: loc.coordinates?.longitude ?? null,
          radius: loc.mapDetails?.radius ?? null,
          street: loc.address?.street?.name ?? '',
          floor: parseStoriaFloor(ch.floor_no),
          totalFloors: ch.building_floors_num ? +ch.building_floors_num : null,
          year: ch.build_year ? +ch.build_year : null,
          status: ch.construction_status ?? null,
          market: ch.market ?? null,
          description: stripHtml(ad.description).slice(0, 4000),
          isPrivate: ad.advertiserType === 'private',
          fetchedAt: Date.now(),
        };
        cache[id] = d;
        fetched++;
      } catch (e) {
        log(`  Storia: nu am putut citi ${it.slug}: ${e.message}`);
        continue;
      }
    }
    const geo = it.location?.reverseGeocoding?.locations || [];
    out.push({
      id, source: 'Storia',
      url: `${BASE}/ro/oferta/${it.slug}`,
      title: it.title,
      price: it.totalPrice.value,
      area: it.areaInSquareMeters,
      rooms: cfg.rooms,
      floor: d.floor ?? LIST_FLOOR[it.floorNumber] ?? null,
      totalFloors: d.totalFloors,
      year: d.year,
      underConstruction: d.status === 'to_completion',
      isNewMarket: d.market === 'primary',
      lat: d.lat, lon: d.lon,
      coordsPrecise: d.lat != null && (d.radius == null || d.radius <= 150),
      coordsRadiusM: d.radius,
      locationText: [d.street, ...geo.map(g => g.name)].filter(Boolean).join(', '),
      description: d.description,
      createdAt: new Date(it.createdAtFirst || it.dateCreated),
      isPrivate: d.isPrivate ?? it.isPrivateOwner,
      seller: it.agency?.name || (it.isPrivateOwner ? 'Proprietar' : ''),
      image: it.images?.[0]?.url ?? null,
    });
  }
  log(`Storia: ${fetched} pagini de anunț citite (restul din cache)`);
  return out;
}
