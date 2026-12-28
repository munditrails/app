// Routing for the open version: OSRM on routing.openstreetmap.de (car, bike, foot; long trips in one
// request) and Valhalla on valhalla1.openstreetmap.de for car routes that avoid highways, tolls or ferries.
// Both are free public services run by FOSSGIS (fair use).
import { LatLng, haversineKm } from './geo';
import { trackedFetch } from './serviceHealth';
import { geocodeAddress } from './geocode';
import type { RoutedLeg, RoutedStep, RoutedTrip, TripRequest } from './routing';
import { SERVICES } from './services';

const OSRM = SERVICES.osrm;
const VALHALLA = `${SERVICES.valhalla}/route`;
const PROFILE: Record<string, string> = { DRIVING: 'routed-car', BICYCLING: 'routed-bike', WALKING: 'routed-foot' };
// Long bike/foot routes are guided through points this far apart on the car route.
const GUIDE_SPACING_KM = 80;
// Above this straight-line distance, bike/foot trips follow the car route's corridor: OSRM's bike and
// foot profiles otherwise happily chain long ferries (e.g. Tanger-Med → Genoa) as the "fastest" way.
const GUIDED_ABOVE_KM = 150;

/**
 * OSRM marks some ferries as "pushing bike". A ferry is also recognisable by its shape: a long step drawn
 * with very few points (a straight line over water), which no road has.
 */
export function isFerryStep(step: { mode?: string; name?: string; distance: number; geometry?: { coordinates: unknown[] } }): boolean {
  if (step.mode === 'ferry' || step.mode === 'train') return true;
  const points = step.geometry?.coordinates.length || 0;
  if (step.distance > 20_000 && points > 0 && step.distance / points > 3_000) return true;
  return /ferry|ferri|traghetto|\(GNV\)|grimaldi|tirrenia|moby|bal[eé]aria|trasmed|naviera/i.test(step.name || '');
}

interface Loc { at: LatLng; via: boolean }

async function resolve(req: TripRequest): Promise<Loc[]> {
  const all = [{ location: req.origin, via: false }, ...req.stops.map(s => ({ location: s.location, via: Boolean(s.via) })), { location: req.destination, via: false }];
  return Promise.all(all.map(async ({ location, via }) => {
    const at = typeof location === 'string' ? await geocodeAddress(location) : location;
    if (!at) throw new Error(`NOT_FOUND: ${String(location)}`);
    return { at, via };
  }));
}

const describe = (step: any) => {
  const m = step.maneuver || {};
  const road = [step.name, step.ref].filter(Boolean).join(' ');
  if (isFerryStep(step)) return `Take the ferry${road ? ` ${road}` : ''}`;
  const verb = m.type === 'depart' ? 'Head' : m.type === 'arrive' ? 'Arrive' : m.modifier ? `Turn ${m.modifier}` : 'Continue';
  return road ? `${verb} onto ${road}` : verb;
};

// A point OSRM moved further than this to reach its road network is on a part of the map the network doesn't
// connect to (e.g. Morocco seen from Lisbon: the car network has no ferry over the Strait of Gibraltar, so OSRM
// quietly moved Rabat to Tarifa, or Lisbon to Tangier, and half the trip vanished from the map).
const SNAP_KM = 15;
interface Snap { km: number; at: LatLng }

async function osrm(profile: string, locs: Loc[], depth = 0): Promise<RoutedTrip> {
  const { trip, snaps } = await osrmRequest(profile, locs);
  if (depth > 2 || locs.length < 2 || !snaps.some(s => s.km > SNAP_KM)) return trip;
  return stitch(profile, locs, snaps, depth);
}

/** A crossing the routing network doesn't have (a ferry or boat), drawn straight. */
function crossing(from: LatLng, to: LatLng): RoutedStep {
  const km = haversineKm(from, to);
  return { instruction: 'Ferry or boat crossing (not in the road data: check how to cross)', distanceMeters: km * 1000, durationSeconds: (km / 25) * 3600, ferry: true };
}
const joinLegs = (a: RoutedLeg, b: RoutedLeg): RoutedLeg => ({
  distanceMeters: a.distanceMeters + b.distanceMeters, durationSeconds: a.durationSeconds + b.durationSeconds,
  path: [...a.path, ...b.path], steps: [...a.steps, ...b.steps],
});

const lerp = (a: LatLng, b: LatLng, t: number): LatLng => ({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t });

/** A place on the far side of a gap closest to it: walking from `from` (beyond the gap) straight toward `port`
 *  (where the near network ends), the last point that still routes from `from` with both ends on the road, i.e.
 *  the far coast. So only the water is drawn as a crossing, not the whole way to a lone stop (Porto → Marrakech
 *  without stops was a 530 km "ferry" from Tarifa). Null if it can't tell. */
export async function landing(
  route: (a: LatLng, b: LatLng) => Promise<{ ok: boolean; at?: LatLng }>, from: LatLng, port: LatLng,
): Promise<LatLng | null> {
  const probe = (t: number) => route(from, lerp(from, port, t)).catch(() => ({ ok: false, at: undefined as LatLng | undefined }));
  // All along the line at once (a gap in a desert's roads is not the sea): the furthest point that still routes.
  const ts = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95];
  const res = await Promise.all(ts.map(probe));
  const k = res.map(r => r.ok).lastIndexOf(true);
  if (k < 0) return null;
  let good = ts[k], bad = ts[k + 1] ?? 1, at = res[k].at || lerp(from, port, good);
  for (let i = 0; i < 3; i++) {
    const t = (good + bad) / 2, r = await probe(t);
    if (r.ok) { good = t; at = r.at || lerp(from, port, t); } else bad = t;
  }
  return at;
}

async function onRoad(profile: string, a: LatLng, b: LatLng) {
  // The landing is the road point it snapped to (not the probe, which may be out at sea near the coast).
  const { snaps } = await osrmRequest(profile, [{ at: a, via: false }, { at: b, via: false }]);
  return { ok: (snaps[0]?.km ?? 99) <= SNAP_KM && (snaps[1]?.km ?? 99) <= SNAP_KM, at: snaps[1]?.at };
}

/** Real ferry lines the car network lacks (both ways). Where the server snaps a stop across the gap is no guide
 *  to where the gap is (it moved Dakar to Sagres, across the Atlantic), so these are tried first. */
export const FERRY_PORTS: [LatLng, LatLng][] = [
  [{ lat: 36.128, lng: -5.443 }, { lat: 35.888, lng: -5.502 }], // Algeciras – Tanger Med
  [{ lat: 36.128, lng: -5.443 }, { lat: 35.889, lng: -5.315 }], // Algeciras – Ceuta
  [{ lat: 36.834, lng: -2.461 }, { lat: 35.274, lng: -2.931 }], // Almería – Nador
  [{ lat: 38.131, lng: 13.367 }, { lat: 36.811, lng: 10.305 }], // Palermo – Tunis (La Goulette)
  [{ lat: 43.303, lng: 5.364 }, { lat: 36.773, lng: 3.067 }], // Marseille – Algiers
];

/** By the ferry line that gives the shortest trip, if one joins the two sides: road, crossing, road. */
async function viaPorts(profile: string, a: LatLng, b: LatLng): Promise<RoutedLeg | null> {
  const road = (x: LatLng, y: LatLng) => osrmRequest(profile, [{ at: x, via: false }, { at: y, via: false }])
    .then(r => (r.snaps.every(s => s.km <= SNAP_KM) ? r.trip.legs[0] : null)).catch(() => null);
  const options = await Promise.all(FERRY_PORTS.flatMap(([p, q]) => [[p, q], [q, p]]).map(async ([p, q]) => {
    const [x, y] = await Promise.all([road(a, p), road(q, b)]);
    if (!x || !y) return null;
    const c = crossing(p, q);
    return joinLegs(joinLegs(x, { path: [p, q], steps: [c], distanceMeters: c.distanceMeters, durationSeconds: c.durationSeconds }), y);
  }));
  const ok = options.filter((o): o is RoutedLeg => Boolean(o));
  return ok.length ? ok.reduce((m, o) => (o.distanceMeters < m.distanceMeters ? o : m)) : null;
}

/** From one point to the next across the gap: the road to where the network ends (usually the port), the
 *  crossing to the far coast, and the road on from there; or the other way round when it's the start that lies on
 *  the other side. */
async function bridge(profile: string, a: LatLng, b: LatLng): Promise<RoutedLeg> {
  const { trip, snaps } = await osrmRequest(profile, [{ at: a, via: false }, { at: b, via: false }]);
  const ferry = await viaPorts(profile, a, b).catch(() => null);
  if (ferry) return ferry;
  let leg = trip.legs[0];
  const join = (x: RoutedLeg, y: RoutedLeg) => joinLegs(x, y);
  const cross = (from: LatLng, to: LatLng): RoutedLeg => {
    const step = crossing(from, to);
    return { path: [from, to], steps: [step], distanceMeters: step.distanceMeters, durationSeconds: step.durationSeconds };
  };
  if (snaps[1]?.km > SNAP_KM) {
    const port = snaps[1].at;
    const land = await landing((x, y) => onRoad(profile, x, y), b, port).catch(() => null);
    const after = land ? (await osrmRequest(profile, [{ at: land, via: false }, { at: b, via: false }]).catch(() => null))?.trip.legs[0] : null;
    leg = after ? join(join(leg, cross(port, land!)), after) : join(leg, cross(port, b));
  }
  if (snaps[0]?.km > SNAP_KM) {
    const port = snaps[0].at;
    const land = await landing((x, y) => onRoad(profile, x, y), a, port).catch(() => null);
    const before = land ? (await osrmRequest(profile, [{ at: a, via: false }, { at: land, via: false }]).catch(() => null))?.trip.legs[0] : null;
    leg = before ? join(join(before, cross(land!, port)), leg) : join(cross(a, port), leg);
  }
  return leg;
}

/** The trip in pieces the network does connect (runs of points on the same side), joined by crossings. Each
 *  piece's ends are requested as stops so its legs line up; then legs are joined back between the real stops. */
async function stitch(profile: string, locs: Loc[], snaps: Snap[], depth: number): Promise<RoutedTrip> {
  const far = snaps.map(s => s.km > SNAP_KM);
  const runs: number[][] = [];
  far.forEach((f, i) => { if (i && f === far[i - 1]) runs[runs.length - 1].push(i); else runs.push([i]); });
  const pieces: { leg: RoutedLeg; end: number }[] = [];
  for (let r = 0; r < runs.length; r++) {
    const run = runs[r];
    if (run.length >= 2) {
      const sub = run.map((i, k) => ({ at: locs[i].at, via: k > 0 && k < run.length - 1 ? locs[i].via : false }));
      const part = await osrm(profile, sub, depth + 1);
      const ends = run.filter((i, k) => k > 0 && !sub[k].via);
      part.legs.forEach((leg, k) => pieces.push({ leg, end: ends[k] ?? run[run.length - 1] }));
    }
    if (r + 1 < runs.length) {
      const a = run[run.length - 1], b = runs[r + 1][0];
      pieces.push({ leg: await bridge(profile, locs[a].at, locs[b].at), end: b });
    }
  }
  const legs: RoutedLeg[] = [];
  let cur: RoutedLeg | null = null;
  for (const p of pieces) {
    cur = cur ? joinLegs(cur, p.leg) : p.leg;
    if (!locs[p.end].via || p.end === locs.length - 1) { legs.push(cur); cur = null; }
  }
  if (cur) legs.push(cur);
  return { legs };
}

async function osrmRequest(profile: string, locs: Loc[]): Promise<{ trip: RoutedTrip; snaps: Snap[] }> {
  const coords = locs.map(l => `${l.at.lng.toFixed(6)},${l.at.lat.toFixed(6)}`).join(';');
  const breaks = locs.map((l, i) => (l.via ? -1 : i)).filter(i => i >= 0).join(';');
  const url = `${OSRM}/${profile}/route/v1/driving/${coords}?overview=false&steps=true&geometries=geojson&waypoints=${breaks}`;
  // The public server is busy at times: one retry before giving up on the whole plan.
  let res: Response | null = null;
  let data: any = {};
  for (const delay of [0, 1500]) {
    if (delay) await new Promise(r => setTimeout(r, delay));
    res = await trackedFetch('osrm', url, { signal: AbortSignal.timeout(25000) }).catch(() => null);
    data = res ? await res.json().catch(() => ({})) : {};
    if (data.code === 'Ok' && data.routes?.length) break;
  }
  if (data.code !== 'Ok' || !data.routes?.length) throw new Error(data.code === 'NoRoute' ? 'ZERO_RESULTS' : `OSRM ${data.code || res?.status || 'unreachable'}`);
  const snaps: Snap[] = (data.waypoints || []).map((w: any) => ({ km: (w.distance || 0) / 1000, at: { lat: w.location[1], lng: w.location[0] } }));
  return { snaps, trip: {
    legs: data.routes[0].legs.map((leg: any): RoutedLeg => ({
      distanceMeters: leg.distance,
      durationSeconds: leg.duration,
      path: leg.steps.flatMap((st: any) => st.geometry.coordinates.map(([lng, lat]: [number, number]) => ({ lat, lng }))),
      steps: leg.steps.map((st: any): RoutedStep => ({
        instruction: describe(st),
        distanceMeters: st.distance,
        durationSeconds: st.duration,
        ferry: isFerryStep(st),
      })),
    })),
  } };
}

/** Valhalla's encoded polyline (precision 6) → points. */
export function decodePolyline6(encoded: string): LatLng[] {
  const points: LatLng[] = [];
  let index = 0, lat = 0, lng = 0;
  while (index < encoded.length) {
    for (const axis of [0, 1]) {
      let result = 0, shift = 0, b: number;
      do { b = encoded.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 0) lat += delta; else lng += delta;
    }
    points.push({ lat: lat / 1e6, lng: lng / 1e6 });
  }
  return points;
}

async function valhallaCar(locs: Loc[], req: TripRequest): Promise<RoutedTrip> {
  const res = await trackedFetch('valhalla', VALHALLA, {
    signal: AbortSignal.timeout(30000),
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      locations: locs.map(l => ({ lat: l.at.lat, lon: l.at.lng, type: l.via ? 'through' : 'break' })),
      costing: 'auto',
      costing_options: { auto: {
        use_highways: req.options?.avoidHighways ? 0 : 0.5,
        use_tolls: req.options?.avoidTolls ? 0 : 0.5,
        use_ferry: req.options?.avoidFerries ? 0 : 0.5,
      } },
      units: 'kilometers',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.trip) throw new Error(`Valhalla: ${data.error || res.status}`);
  return {
    legs: data.trip.legs.map((leg: any): RoutedLeg => ({
      distanceMeters: leg.summary.length * 1000,
      durationSeconds: leg.summary.time,
      path: decodePolyline6(leg.shape),
      steps: leg.maneuvers.map((m: any): RoutedStep => ({
        instruction: [m.instruction, ...(m.street_names || [])].join(' '),
        distanceMeters: m.length * 1000,
        durationSeconds: m.time,
        ferry: m.type === 28,
      })),
    })),
  };
}

/** Points every `spacingKm` along a path (not including its ends). */
function guidePoints(path: LatLng[], spacingKm: number): LatLng[] {
  const out: LatLng[] = [];
  let km = 0;
  for (let i = 1; i < path.length; i++) {
    km += haversineKm(path[i - 1], path[i]);
    if (km >= spacingKm && i < path.length - 1) { out.push(path[i]); km = 0; }
  }
  return out;
}

export async function osmTrip(req: TripRequest): Promise<RoutedTrip> {
  const profile = PROFILE[req.travelMode];
  if (!profile) throw new Error(`Unsupported travel mode ${req.travelMode}`);
  const locs = await resolve(req);
  const avoid = req.options || { avoidHighways: false, avoidTolls: false, avoidFerries: false };

  if (req.travelMode === 'DRIVING' && (avoid.avoidHighways || avoid.avoidTolls || avoid.avoidFerries)) {
    try {
      return await valhallaCar(locs, req);
    } catch (err) {
      // Valhalla's public service limits car routes to ~1500 km; fall back to the normal route.
      console.warn('Avoid options unavailable for this route; using the normal route.', err);
    }
  }

  const breaks0 = locs.filter(l => !l.via);
  const longestHop = Math.max(...breaks0.slice(1).map((l, i) => haversineKm(breaks0[i].at, l.at)));
  if (req.travelMode !== 'DRIVING' && (avoid.avoidFerries || longestHop > GUIDED_ABOVE_KM)) {
    // Follow the car route (which keeps to land unless a ferry is unavoidable) by adding guide points
    // along it between each pair of stops; OSRM still picks bike/foot-friendly roads between them.
    const car = await osrm(PROFILE.DRIVING, locs);
    // When the user asked to avoid ferries but even the car needs one (islands), route directly.
    if (!avoid.avoidFerries || !car.legs.some(l => l.steps.some(s => s.ferry))) {
      const breaks = locs.filter(l => !l.via);
      const guided: Loc[] = [];
      car.legs.forEach((leg, i) => {
        guided.push(breaks[i]);
        guidePoints(leg.path, GUIDE_SPACING_KM).forEach(at => guided.push({ at, via: true }));
      });
      guided.push(breaks[breaks.length - 1]);
      return osrm(profile, guided);
    }
  }
  return osrm(profile, locs);
}
