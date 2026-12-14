// Coordonatele stațiilor de metrou din București (sursa: OpenStreetMap, decembrie 2026).
export const METRO_STATIONS = [
  ['1 Decembrie 1918', 44.41055, 26.17380], ['1 Mai', 44.47053, 26.05063],
  ['Academia Militară', 44.42893, 26.06288], ['Anghel Saligny', 44.40539, 26.20892],
  ['Apărătorii Patriei', 44.37926, 26.13530], ['Aurel Vlaicu', 44.47916, 26.10023],
  ['Aviatorilor', 44.46613, 26.08653], ['Basarab', 44.45079, 26.06842],
  ['Berceni', 44.36127, 26.14933], ['Constantin Brâncoveanu', 44.39885, 26.10868],
  ['Constantin Brâncuși', 44.41912, 26.02029], ['Costin Georgian', 44.43512, 26.16913],
  ['Crângași', 44.45193, 26.04712], ['Dimitrie Leonida', 44.36890, 26.14365],
  ['Dristor', 44.41990, 26.13990], ['Eroii Revoluției', 44.40428, 26.09658],
  ['Eroilor', 44.43495, 26.07475], ['Favorit', 44.42464, 26.04836],
  ['Gara de Nord', 44.44730, 26.07520], ['Gorjului', 44.43421, 26.02128],
  ['Grivița', 44.46176, 26.05750], ['Grozăvești', 44.44274, 26.06036],
  ['Izvor', 44.43306, 26.08959], ['Jiului', 44.48155, 26.04154],
  ['Laminorului', 44.49434, 26.03195], ['Lujerului', 44.43438, 26.03258],
  ['Mihai Bravu', 44.41129, 26.12589], ['Nicolae Grigorescu', 44.41344, 26.16075],
  ['Nicolae Teclu', 44.40729, 26.19440], ['Obor', 44.44941, 26.12461],
  ['Orizont', 44.42587, 26.05589], ['Pantelimon', 44.44052, 26.19260],
  ['Parc Bazilescu', 44.48665, 26.03757], ['Parc Drumul Taberei', 44.42222, 26.03309],
  ['Petrache Poenaru', 44.44554, 26.04583], ['Piața Iancului', 44.44170, 26.13232],
  ['Piața Muncii', 44.43183, 26.13868], ['Piața Romană', 44.44555, 26.09765],
  ['Piața Sudului', 44.39256, 26.12267], ['Piața Unirii', 44.42760, 26.10280],
  ['Piața Victoriei', 44.45230, 26.08675], ['Pipera', 44.48062, 26.11651],
  ['Politehnica', 44.43528, 26.05540], ['Preciziei', 44.43058, 25.99097],
  ['Păcii', 44.43391, 26.00413], ['Republica', 44.43419, 26.18511],
  ['Romancierilor', 44.42299, 26.02462], ['Râul Doamnei', 44.41524, 26.02420],
  ['Străulești', 44.50166, 26.02624], ['Timpuri Noi', 44.41696, 26.11335],
  ['Tineretului', 44.41538, 26.10448], ['Titan', 44.42579, 26.16272],
  ['Tudor Arghezi', 44.34814, 26.15919], ['Tudor Vladimirescu', 44.42306, 26.04130],
  ['Universitate', 44.43572, 26.10238], ['Valea Ialomiței', 44.42111, 26.01444],
  ['Ștefan cel Mare', 44.45288, 26.10469],
].map(([name, lat, lon]) => ({ name, lat, lon }));

export function distanceM(lat1, lon1, lat2, lon2) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function nearestStation(lat, lon) {
  let best = null;
  for (const s of METRO_STATIONS) {
    const d = distanceM(lat, lon, s.lat, s.lon);
    if (!best || d < best.distance) best = { name: s.name, distance: d };
  }
  return best;
}

const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export function stationByName(name) {
  return METRO_STATIONS.find(s => norm(s.name) === norm(name));
}
