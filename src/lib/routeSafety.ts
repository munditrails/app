// Overland safety along a planned route: the countries it crosses (in order, with their advice level), the advice
// areas, news incidents and natural hazards close to it. Uses the same data as the safety layer (/api/safety) and the
// Natural Earth country borders (1:50m, loaded only when needed).
import { COUNTRY_CODE } from './countryCodes';
import type { SafetyArea, SafetyCountry, SafetyData, SafetyEvent, SafetyIncident } from '../../server/safety';

type LatLng = [number, number];
type Ring = [number, number][]; // [lng, lat]
interface Shape { name: string; code?: string; box: [number, number, number, number]; polys: Ring[][] }

// Natural Earth's short names → the names in the safety data.
const ALIASES: Record<string, string> = {
  'United States of America': 'USA', 'Puerto Rico': 'USA', 'Guam': 'USA', 'U.S. Virgin Is.': 'USA', 'American Samoa': 'USA', 'N. Mariana Is.': 'USA',
  'Gambia': 'The Gambia', 'eSwatini': 'Eswatini', 'Dem. Rep. Congo': 'Democratic Republic of the Congo', 'Macedonia': 'North Macedonia',
  'Bosnia and Herz.': 'Bosnia and Herzegovina', 'Myanmar': 'Myanmar (Burma)', 'Micronesia': 'Federated States of Micronesia',
  'Marshall Is.': 'Marshall Islands', 'W. Sahara': 'Western Sahara', 'Antigua and Barb.': 'Antigua and Barbuda', 'British Virgin Is.': 'British Virgin Islands',
  'Cayman Is.': 'Cayman Islands', 'Dominican Rep.': 'Dominican Republic', 'St. Kitts and Nevis': 'St Kitts and Nevis', 'Saint Lucia': 'St Lucia',
  'Sint Maarten': 'St Maarten', 'St-Martin': 'St Martin and St Barthélemy', 'St-Barthélemy': 'St Martin and St Barthélemy',
  'St. Pierre and Miquelon': 'St Pierre & Miquelon', 'St. Vin. and Gren.': 'St Vincent and the Grenadines', 'Turks and Caicos Is.': 'Turks and Caicos Islands',
  'Falkland Is.': 'Falkland Islands', 'Fr. Polynesia': 'French Polynesia', 'S. Geo. and the Is.': 'South Georgia and the South Sandwich Islands',
  'Saint Helena': 'St Helena, Ascension and Tristan da Cunha', 'Cook Is.': 'Cook Islands, Tokelau and Niue', 'Niue': 'Cook Islands, Tokelau and Niue',
  'Cabo Verde': 'Cape Verde', 'Central African Rep.': 'Central African Republic', 'Eq. Guinea': 'Equatorial Guinea',
  'Br. Indian Ocean Ter.': 'British Indian Ocean Territory', 'S. Sudan': 'South Sudan', 'Solomon Is.': 'Solomon Islands',
  'Wallis and Futuna Is.': 'Wallis and Futuna', 'Pitcairn Is.': 'Pitcairn Island', 'Somaliland': 'Somalia', 'N. Cyprus': 'Cyprus',
  'Vatican': 'Italy', 'Åland': 'Finland', 'Faeroe Is.': 'Denmark', 'Greenland': 'Denmark',
};
export const safetyName = (atlasName: string) => ALIASES[atlasName] || atlasName;

let shapes: Promise<Shape[]> | null = null;
export function loadShapes(): Promise<Shape[]> {
  shapes ||= Promise.all([import('world-atlas/countries-50m.json'), import('topojson-client')]).then(([topo, { feature }]) => {
    const t = (topo as any).default || topo;
    const fc = feature(t, t.objects.countries) as unknown as { features: { id?: string; properties: { name: string }; geometry: { type: string; coordinates: any } | null }[] };
    const out: Shape[] = [];
    for (const f of fc.features) {
      if (!f.geometry) continue;
      const polys: Ring[][] = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
      for (const p of polys) for (const [x, y] of p[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      out.push({ name: f.properties.name, code: COUNTRY_CODE[f.id || f.properties.name], box: [x0, y0, x1, y1], polys });
    }
    return out;
  });
  return shapes;
}

function inRing(x: number, y: number, ring: Ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The country at a point (its name in the safety data), or null at sea. */
export function countryAt(list: Shape[], [lat, lng]: LatLng): string | null {
  for (const s of list) {
    const [x0, y0, x1, y1] = s.box;
    if (lng < x0 || lng > x1 || lat < y0 || lat > y1) continue;
    for (const p of s.polys) if (inRing(lng, lat, p[0]) && !p.slice(1).some(h => inRing(lng, lat, h))) {
      // France's polygon includes French Guiana.
      if (s.name === 'France' && lng < -40) return 'French Guiana';
      return safetyName(s.name);
    }
  }
  return null;
}

/** The ISO two-letter code of the country at a point, or null at sea. */
export function codeAt(list: Shape[], [lat, lng]: LatLng): string | null {
  for (const s of list) {
    const [x0, y0, x1, y1] = s.box;
    if (lng < x0 || lng > x1 || lat < y0 || lat > y1) continue;
    for (const p of s.polys) if (inRing(lng, lat, p[0]) && !p.slice(1).some(h => inRing(lng, lat, h))) {
      if (s.code === 'FR' && lng < -40) return 'GF';
      return s.code || null;
    }
  }
  return null;
}

export const distKm = (a: LatLng, b: LatLng) => {
  const r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLng = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
};

/** Points along the route about every `stepKm` (and every leg's ends). */
export function sample(paths: LatLng[][], stepKm = 5): LatLng[] {
  const out: LatLng[] = [];
  for (const path of paths) {
    if (!path.length) continue;
    out.push(path[0]);
    let since = 0;
    for (let i = 1; i < path.length; i++) {
      const d = distKm(path[i - 1], path[i]);
      // Long straight pieces (ferries, flights, straight lines): points in between too.
      const n = Math.floor(d / stepKm);
      for (let k = 1; k <= n; k++) {
        const f = k / (n + 1);
        out.push([path[i - 1][0] + (path[i][0] - path[i - 1][0]) * f, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * f]);
      }
      since += d;
      if (since >= stepKm || i === path.length - 1) { out.push(path[i]); since = 0; }
    }
  }
  return out;
}

/** How close a place is to the route (km), from the sampled points. */
function nearest(points: LatLng[], at: LatLng) {
  let best = Infinity;
  for (const p of points) {
    // Cheap rejection first: a degree of latitude is about 111 km.
    if (Math.abs(p[0] - at[0]) * 111 > best) continue;
    const d = distKm(p, at);
    if (d < best) best = d;
  }
  return best;
}

export interface RouteSafety {
  countries: { name: string; country?: SafetyCountry; index: number }[];
  areas: { area: SafetyArea; index: number; km: number }[];
  incidents: { incident: SafetyIncident; index: number; km: number }[];
  events: { event: SafetyEvent; index: number; km: number }[];
  /** The highest advice level on the route (countries and areas), 0 when nothing is known. */
  worst: number;
}

export const NEAR = { area: 100, incident: 50, event: 150 };

/** Pure part (tested): what lies along the route, given a way to tell the country at a point. */
export function routeSafetyFrom(points: LatLng[], data: SafetyData, country: (p: LatLng) => string | null): RouteSafety {
  const names: string[] = [];
  for (const p of points) {
    const c = country(p);
    if (c && names[names.length - 1] !== c && !names.includes(c)) names.push(c);
  }
  const byName = new Map(data.countries.map((c, i) => [c.name, i] as const));
  const countries = names.map(name => ({ name, country: byName.has(name) ? data.countries[byName.get(name)!] : undefined, index: byName.get(name) ?? -1 }));
  const crossed = new Set(names);
  const areas = data.areas.map((area, index) => ({ area, index, km: crossed.has(area.country) ? nearest(points, area.at) : Infinity }))
    .filter(a => a.km <= NEAR.area).sort((a, b) => b.area.level - a.area.level || a.km - b.km);
  const incidents = data.incidents.map((incident, index) => ({ incident, index, km: nearest(points, incident.at) }))
    .filter(a => a.km <= NEAR.incident).sort((a, b) => a.km - b.km);
  const events = data.events.map((event, index) => ({ event, index, km: nearest(points, event.at) }))
    .filter(a => a.km <= NEAR.event).sort((a, b) => a.km - b.km);
  const worst = Math.max(0, ...countries.map(c => c.country?.level || 0), ...areas.map(a => a.area.level));
  return { countries, areas, incidents, events, worst };
}

export async function routeSafety(paths: LatLng[][], data: SafetyData): Promise<RouteSafety> {
  const list = await loadShapes();
  const points = sample(paths);
  return routeSafetyFrom(points, data, p => countryAt(list, p));
}
