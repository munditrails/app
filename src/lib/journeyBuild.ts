// The import tool's second half, in the browser: a journey read by the AI (ordered places) becomes a map journey.
// Places are found with the app's geocoder, road legs routed with OSRM, other legs drawn as great-circle lines,
// and each stop gets the free-licence lead photo of its town's Wikipedia article (Wikimedia Commons only).
import { geocodeAddress } from './geocode';
import { SERVICES } from './services';
import type { Journey, JourneyFerry, JourneyLeg, JourneyPhoto, JourneyStop, LegKind } from './inspiration';
import { ON_ROAD } from './inspiration';

export interface JourneyDraft {
  title: string; who: string; when: string; vehicle: string; kind: string; summary: string;
  sources: { label: string; url: string }[];
  stops: { name: string; place: string; date: string; by: LegKind; text: string; noPhoto?: boolean; ferryFrom?: string; ferryTo?: string }[];
}

type Pt = [number, number];
const toRad = (d: number) => (d * Math.PI) / 180;
export function kmBetween(a: Pt, b: Pt): number {
  const h = Math.sin(toRad(b[0] - a[0]) / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(toRad(b[1] - a[1]) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** A great-circle line (long flights and sea crossings curve as on a globe). */
export function arc(a: Pt, b: Pt, n = 24): Pt[] {
  const [la1, lo1, la2, lo2] = [a[0], a[1], b[0], b[1]].map(toRad);
  const d = 2 * Math.asin(Math.sqrt(Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin((lo2 - lo1) / 2) ** 2));
  if (d < 1e-6) return [a, b];
  return Array.from({ length: n + 1 }, (_, i) => {
    const f = i / n, A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(la1) * Math.cos(lo1) + B * Math.cos(la2) * Math.cos(lo2);
    const y = A * Math.cos(la1) * Math.sin(lo1) + B * Math.cos(la2) * Math.sin(lo2);
    const z = A * Math.sin(la1) + B * Math.sin(la2);
    return [(Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI, (Math.atan2(y, x) * 180) / Math.PI] as Pt;
  });
}

/** Douglas–Peucker in degrees (0.01° ≈ 1 km of detail). */
export function simplify(points: Pt[], tol = 0.01): Pt[] {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    const [ax, ay] = points[s], [bx, by] = points[e];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    let max = 0, at = -1;
    for (let i = s + 1; i < e; i++) {
      // A loop (start and end at the same place) has no segment to measure from: measure from the start instead.
      const d = len < 1e-9 ? Math.hypot(points[i][0] - ax, points[i][1] - ay) : Math.abs(dy * points[i][0] - dx * points[i][1] + bx * ay - by * ax) / len;
      if (d > max) { max = d; at = i; }
    }
    if (max > tol && at > 0) { keep[at] = 1; stack.push([s, at], [at, e]); }
  }
  return points.filter((_, i) => keep[i]);
}
const round = (line: Pt[]) => line.map(([lat, lng]) => [Math.round(lat * 1e4) / 1e4, Math.round(lng * 1e4) / 1e4] as Pt);

async function osrmLine(a: Pt, b: Pt, profile = 'routed-car/route/v1/driving'): Promise<{ km: number; waterKm: number; line: Pt[] } | null> {
  try {
    // The free routing service sometimes answers "busy" (429/5xx) or not at all: try again, a little later.
    let res: Response | null = null;
    for (const wait of [0, 1500, 4000]) {
      if (wait) await new Promise(r => setTimeout(r, wait));
      try {
        res = await fetch(`${SERVICES.osrm}/${profile}/${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=geojson&steps=true`, { signal: AbortSignal.timeout(30000) });
        if (res.ok || (res.status !== 429 && res.status < 500)) break;
      } catch { res = null; }
    }
    if (!res) return null;
    const r = res.ok ? (await res.json()).routes?.[0] : null;
    if (!r) return null;
    const waterKm = (r.legs || []).flatMap((l: { steps?: { mode?: string; distance: number }[] }) => l.steps || [])
      .filter((x: { mode?: string }) => x.mode === 'ferry').reduce((sum: number, x: { distance: number }) => sum + x.distance, 0) / 1000;
    return { km: r.distance / 1000, waterKm, line: r.geometry.coordinates.map(([lng, lat]: number[]) => [lat, lng] as Pt) };
  } catch { return null; }
}
const roadLine = (a: Pt, b: Pt) => osrmLine(a, b);
/** A boat leg along the riverboat and ferry lines OpenStreetMap has (the walking profile takes ferries): only when most of
 *  it is on water and it isn't a long detour, else nothing ("by boat" drawn by road would mislead). */
async function waterLine(a: Pt, b: Pt): Promise<{ km: number; line: Pt[] } | null> {
  const r = await osrmLine(a, b, 'routed-foot/route/v1/foot');
  return r && r.waterKm >= r.km * 0.6 && r.km < kmBetween(a, b) * 2.5 ? r : null;
}

/** Car ferries a leg marked "ferry" may take when the map has no ferry line: [one terminal, the other, name]. */
export const FERRY_CROSSINGS: [Pt, Pt, string][] = [
  [[-2.5054, -44.5206], [-2.5355, -44.3556], 'Cujupe – São Luís (Ponta da Espera)'],
  [[36.128, -5.443], [35.888, -5.502], 'Algeciras – Tanger Med'],
  [[36.128, -5.443], [35.889, -5.315], 'Algeciras – Ceuta'],
  [[36.834, -2.461], [35.274, -2.931], 'Almería – Nador'],
  [[38.131, 13.367], [36.811, 10.305], 'Palermo – Tunis'],
  [[43.303, 5.364], [36.773, 3.067], 'Marseille – Algiers'],
];

/** Road to a known ferry, the crossing, road on: when it is a short way round (both terminals roughly on the way). */
async function viaCrossing(a: Pt, b: Pt): Promise<{ km: number; line: Pt[] } | null> {
  const straight = kmBetween(a, b);
  const options = FERRY_CROSSINGS.flatMap(([p, q]) => [[p, q], [q, p]] as [Pt, Pt][])
    .map(([p, q]) => ({ p, q, guess: kmBetween(a, p) + kmBetween(p, q) + kmBetween(q, b) }))
    .filter(o => o.guess < straight * 1.5).sort((x, y) => x.guess - y.guess).slice(0, 2);
  let best: { km: number; line: Pt[] } | null = null;
  for (const { p, q } of options) {
    const [x, y] = await Promise.all([kmBetween(a, p) < 1 ? { km: 0, line: [a, p] } : roadLine(a, p), kmBetween(q, b) < 1 ? { km: 0, line: [q, b] } : roadLine(q, b)]);
    if (!x || !y) continue;
    const km = x.km + kmBetween(p, q) + y.km;
    if (!best || km < best.km) best = { km, line: [...x.line, ...arc(p, q, 4), ...y.line] };
  }
  return best;
}

/** The two ferry terminals a traveller named for a leg, found on the map near it (else an error naming the place). */
export async function ferryTerminals(f: JourneyFerry, a: Pt, b: Pt): Promise<[Pt, Pt]> {
  if (f.at) return f.at;
  const near = Math.max(150, kmBetween(a, b));
  const find = async (name: string): Promise<Pt> => {
    const hit = await geocodeAddress(name).catch(() => null);
    const at: Pt | null = hit ? [Math.round(hit.lat * 1e4) / 1e4, Math.round(hit.lng * 1e4) / 1e4] : null;
    if (!at || Math.min(kmBetween(at, a), kmBetween(at, b)) > near) throw new Error(`ferry:${name}`);
    return at;
  };
  return [await find(f.from), await find(f.to)];
}

/** Road, the ferry between the two terminals, road on. */
async function viaFerry(a: Pt, b: Pt, p: Pt, q: Pt): Promise<{ km: number; line: Pt[] }> {
  const [x, y] = await Promise.all([kmBetween(a, p) < 1 ? null : roadLine(a, p), kmBetween(q, b) < 1 ? null : roadLine(q, b)]);
  const first = x || { km: kmBetween(a, p), line: [a, p] }, last = y || { km: kmBetween(q, b), line: [q, b] };
  return { km: first.km + kmBetween(p, q) + last.km, line: [...first.line, ...arc(p, q, 4), ...last.line] };
}

/** The piece of one of the traveller's own tracks (GPX/KML) that joins two stops, if one passes near both. */
export function trackPiece(tracks: Pt[][], a: Pt, b: Pt, nearKm = 15): { km: number; line: Pt[] } | null {
  const nearest = (t: Pt[], to: Pt, from = 0) => {
    let at = -1, d = Infinity;
    for (let i = from; i < t.length; i++) { const k = kmBetween(t[i], to); if (k < d) { d = k; at = i; } }
    return { at, d };
  };
  let best: { km: number; line: Pt[] } | null = null;
  for (const t of tracks) {
    if (t.length < 2) continue;
    const s = nearest(t, a);
    if (s.d > nearKm) continue;
    let e = nearest(t, b, s.at + 1);
    let line: Pt[];
    if (e.d <= nearKm && e.at > s.at) line = t.slice(s.at, e.at + 1);
    else {
      e = nearest(t, b);
      if (e.d > nearKm || e.at === s.at) continue;
      line = t.slice(Math.min(s.at, e.at), Math.max(s.at, e.at) + 1);
      if (e.at < s.at) line.reverse();
    }
    let km = 0;
    for (let i = 1; i < line.length; i++) km += kmBetween(line[i - 1], line[i]);
    // A piece much longer than needed (a loop back on itself) is skipped.
    if (km > Math.max(5, kmBetween(a, b) * 6)) continue;
    if (!best || km < best.km) best = { km, line: [a, ...line, b] };
  }
  return best;
}

/** The line of each leg between stops: the traveller's own track where it covers the leg; roads for riding legs; river
 *  and sea ferry lines for boat legs; for a "ferry" leg with no ferry line, road to a known ferry and across, else road;
 *  else a gentle curve. keep: legs drawn from a track before, kept as they are. */
export const ferryKey = (f?: JourneyFerry) => (f && (f.from.trim() || f.to.trim()) ? `${f.from.trim()}|${f.to.trim()}` : undefined);

/** Legs to draw again after hand edits: those whose way of travel or ferry changed; none changed, all of them. */
export function legsToRedraw(stops: Pick<JourneyStop, 'by' | 'ferry'>[], legs: JourneyLeg[]): number[] {
  const changed = stops.slice(1).map((s, k) => k)
    .filter(k => !legs[k] || (stops[k + 1].by || 'ride') !== legs[k].by || ((stops[k + 1].by || 'ride') === 'ferry' && ferryKey(stops[k + 1].ferry) !== legs[k].via));
  return changed.length ? changed : stops.slice(1).map((_, k) => k);
}

export async function routeLegs(stops: Pick<JourneyStop, 'at' | 'by' | 'ferry'>[], onProgress: (step: string) => void = () => undefined,
  tracks: Pt[][] = [], keep: (JourneyLeg | undefined)[] = [], only?: number[], onMissing: (place: string) => void = () => undefined): Promise<JourneyLeg[]> {
  const legs: JourneyLeg[] = [];
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1].at, b = stops[i].at, by = stops[i].by || 'ride';
    const old = keep[i - 1];
    if (old && only && !only.includes(i - 1)) { legs.push(old); continue; }
    onProgress(`routes ${i}/${stops.length - 1}`);
    if (old?.track && old.by === by) { legs.push(old); continue; }
    const named = by === 'ferry' ? ferryKey(stops[i].ferry) : undefined;
    if (named) {
      try {
        const [p, q] = await ferryTerminals(stops[i].ferry!, a, b);
        const r = await viaFerry(a, b, p, q);
        legs.push({ by, km: Math.round(r.km), line: round(simplify(r.line, 0.01)), via: named });
        continue;
      } catch (err) {
        // A ferry place not found near the leg: say which, and look for a known ferry instead.
        onMissing(String(err instanceof Error ? err.message : err).replace(/^ferry:/, ''));
      }
    }
    const own = tracks.length ? trackPiece(tracks, a, b) : null;
    if (own) { legs.push({ by, km: Math.round(own.km), line: round(simplify(own.line, 0.005)), track: true }); continue; }
    const straight = kmBetween(a, b);
    let line = arc(a, b, Math.max(2, Math.min(48, Math.round(straight / 100)))), km = straight, exact = false;
    if (ON_ROAD.has(by)) {
      let r = await roadLine(a, b);
      // The road goes far round a bay or a strait that a known car ferry crosses: riders take the ferry.
      if (r && r.km > straight * 1.4 && (by === 'ride' || by === 'truck' || by === 'bus')) {
        const ferry = await viaCrossing(a, b);
        if (ferry && ferry.km < r.km * 0.8) r = { ...ferry, waterKm: 0 };
      }
      if (r && r.km < straight * 3) { line = r.line; km = r.km; exact = true; }
    } else if ((by === 'boat' || by === 'ferry') && straight > 2) {
      const w = await waterLine(a, b);
      let r: { km: number; line: Pt[] } | null = w;
      if (!r && by === 'ferry') {
        const [ferry, road] = await Promise.all([viaCrossing(a, b), roadLine(a, b)]);
        r = ferry && (!road || ferry.km < road.km) ? ferry : road && road.km < straight * 2 ? road : null;
      }
      if (r) { line = r.line; km = r.km; exact = true; }
    }
    legs.push({ by, km: Math.round(km), line: round(simplify(line, exact ? 0.01 : 0.05)) });
  }
  return legs;
}

const PHOTO_NEAR_KM = 30;
const plain = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

async function summaryPhoto(title: string, at?: Pt): Promise<JourneyPhoto | undefined> {
  const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) return undefined;
  const data = await res.json();
  // The article must be about this place: one with coordinates near the stop ("Bonito" alone is a fish).
  if (at) {
    const c = data?.coordinates;
    if (!c || kmBetween(at, [c.lat, c.lon]) > PHOTO_NEAR_KM) return undefined;
  }
  const src: string = data?.thumbnail?.source || '';
  const m = src.match(/\/wikipedia\/commons\/thumb\/[0-9a-f]\/[0-9a-f]{2}\/([^/]+)\//);
  // Drawings (SVG: road signs, maps, flags, logos) don't illustrate a place.
  if (!m || data.type === 'disambiguation' || /\.svg$/i.test(decodeURIComponent(m[1]))) return undefined;
  return { url: src.replace(/\/\d+px-/, '/500px-').replace(/\?.*$/, '').replace('://thumb.wikimedia.org/', '://upload.wikimedia.org/'), page: data.title, source: `https://commons.wikimedia.org/wiki/File:${m[1]}`, credit: 'Wikimedia Commons', license: 'free licence' };
}

/** The lead photo of a place's Wikipedia article, only when it's on Wikimedia Commons (free licences only). With the
 *  stop's position, only an article about a place near it: the plain name first, else the articles near the spot whose
 *  title starts with the name ("Bonito, Mato Grosso do Sul"). No photo rather than a wrong one. */
export async function placePhoto(place: string, at?: Pt): Promise<JourneyPhoto | undefined> {
  try {
    const name = place.split(',')[0].trim();
    const first = await summaryPhoto(name, at);
    if (first || !at) return first;
    const geo = await fetch(`https://en.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${at[0]}|${at[1]}&gsradius=10000&gslimit=20&format=json&origin=*`, { signal: AbortSignal.timeout(10000) });
    const hits: { title: string }[] = geo.ok ? (await geo.json())?.query?.geosearch || [] : [];
    const want = plain(name);
    const match = hits.find(h => plain(h.title) === want || plain(h.title).startsWith(`${want} `));
    return match ? await summaryPhoto(match.title, at) : undefined;
  } catch { return undefined; }
}

export const slug = (text: string) => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'journey';

/** Places found, legs routed, photos picked; stops that can't be found are left out (and listed). */
export async function buildJourney(draft: JourneyDraft, onProgress: (step: string) => void, color = '#0f766e', tracks: Pt[][] = []):
  Promise<{ journey: Journey; skipped: string[] }> {
  const stops: JourneyStop[] = [];
  const skipped: string[] = [];
  for (const [i, s] of draft.stops.entries()) {
    onProgress(`places ${i + 1}/${draft.stops.length}`);
    const at = await geocodeAddress(s.place).catch(() => null);
    if (!at) { skipped.push(s.place); continue; }
    const ferry = i > 0 && s.by === 'ferry' && (s.ferryFrom?.trim() || s.ferryTo?.trim()) ? { ferry: { from: s.ferryFrom?.trim() || '', to: s.ferryTo?.trim() || '' } } : {};
    stops.push({ name: s.name, place: s.place, at: [Math.round(at.lat * 1e4) / 1e4, Math.round(at.lng * 1e4) / 1e4], text: s.text, ...(s.date ? { date: s.date } : {}), ...(i > 0 && s.by !== 'ride' ? { by: s.by } : {}), ...ferry });
  }
  if (stops.length < 2) throw new Error('Fewer than two places could be found on the map.');
  const legs = await routeLegs(stops, onProgress, tracks, [], undefined, place => skipped.push(`ferry: ${place}`));
  for (const [i, s] of stops.entries()) {
    onProgress(`photos ${i + 1}/${stops.length}`);
    // A photo they removed stays removed.
    if (draft.stops.find(d => d.place === s.place && d.name === s.name)?.noPhoto) continue;
    const photo = await placePhoto(s.place || s.name, s.at);
    if (photo) s.photo = photo;
  }
  const all = legs.flatMap(l => l.line);
  const lats = all.map(p => p[0]), lngs = all.map(p => p[1]);
  return {
    skipped,
    journey: {
      id: `${slug(draft.title)}-${Date.now().toString(36)}`,
      title: draft.title, who: draft.who, when: draft.when, vehicle: draft.vehicle, kind: draft.kind, color,
      summary: draft.summary, sources: draft.sources.filter(s => s.label),
      approximate: 'Read from the source by AI and checked by hand; the roads between places are approximate.',
      km: Math.round(legs.reduce((n, l) => n + l.km, 0)),
      bbox: [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)],
      stops, legs, imported: true,
    },
  };
}
