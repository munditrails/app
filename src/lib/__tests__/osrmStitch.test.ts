import { describe, it, expect, vi, afterEach } from 'vitest';
import { osmTrip } from '../osrm';
import { haversineKm } from '../geo';

// A fake OSRM with two road networks that don't connect: Europe (north of 35.9°) and Africa. Like the real
// server, it moves points on the other network to that network's nearest point (Tarifa or Tangier).
const TARIFA = { lat: 36.005, lng: -5.609 }, TANGIER = { lat: 35.787, lng: -5.929 };
const side = (p: { lat: number }) => (p.lat > 35.9 ? 'EU' : 'AF');
function fakeOsrm(url: string) {
  const [, coords, query] = url.match(/driving\/([^?]+)\?(.*)$/)!;
  const pts = coords.split(';').map(c => { const [lng, lat] = c.split(',').map(Number); return { lat, lng }; });
  const net = side(pts[0]);
  const snapped = pts.map(p => (side(p) === net ? p : net === 'EU' ? TARIFA : TANGIER));
  const breaks = (new URLSearchParams(query).get('waypoints') || pts.map((_, i) => i).join(';')).split(';').map(Number);
  const legs = breaks.slice(1).map((b, k) => {
    const seg = snapped.slice(breaks[k], b + 1);
    const steps = seg.slice(1).map((p, i) => ({ distance: haversineKm(seg[i], p) * 1000, duration: 60, mode: 'driving', name: 'road', maneuver: {}, geometry: { coordinates: [[seg[i].lng, seg[i].lat], [p.lng, p.lat]] } }));
    return { distance: steps.reduce((s, x) => s + x.distance, 0), duration: 60 * steps.length, steps };
  });
  return { code: 'Ok', routes: [{ legs }], waypoints: pts.map((p, i) => ({ distance: haversineKm(p, snapped[i]) * 1000, location: [snapped[i].lng, snapped[i].lat] })) };
}

afterEach(() => vi.unstubAllGlobals());

describe('routes across a gap in the road network', () => {
  it('keeps both sides of the trip and joins them with a crossing', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => fakeOsrm(String(url)) })));
    const lisbon = { lat: 38.708, lng: -9.137 }, seville = { lat: 37.389, lng: -5.984 }, rabat = { lat: 33.855, lng: -6.853 }, marrakech = { lat: 31.626, lng: -7.989 };
    const trip = await osmTrip({ origin: lisbon, destination: marrakech, stops: [{ location: seville }, { location: TANGIER, via: true }, { location: rabat }], travelMode: 'DRIVING' } as any);
    expect(trip.legs).toHaveLength(3);
    // Day 1 starts in Lisbon (it used to start in Tangier), day 2 crosses the strait and ends in Rabat.
    expect(haversineKm(trip.legs[0].path[0], lisbon)).toBeLessThan(1);
    const day2 = trip.legs[1];
    expect(haversineKm(day2.path[0], seville)).toBeLessThan(1);
    expect(haversineKm(day2.path[day2.path.length - 1], rabat)).toBeLessThan(1);
    expect(day2.steps.some(s => s.ferry)).toBe(true);
    // By the real ferry line (Algeciras – Tanger Med), not a straight line from wherever the road data stops.
    expect(day2.path.some(p => haversineKm(p, { lat: 36.128, lng: -5.443 }) < 1)).toBe(true);
    expect(haversineKm(trip.legs[2].path[trip.legs[2].path.length - 1], marrakech)).toBeLessThan(1);
  });

  it('a connected trip is one request, unchanged', async () => {
    const f = vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => fakeOsrm(String(url)) }));
    vi.stubGlobal('fetch', f);
    const trip = await osmTrip({ origin: { lat: 38.7, lng: -9.1 }, destination: { lat: 37.4, lng: -6 }, stops: [], travelMode: 'DRIVING' } as any);
    expect(trip.legs).toHaveLength(1);
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('landing', () => {
  it('finds the far coast between a lone stop and the port', async () => {
    const { landing } = await import('../osrm');
    // Land from lat 0 to 9.5 (the far side), sea beyond, port at lat 10.
    const route = async (_a: any, b: any) => ({ ok: b.lat <= 9.5, at: b });
    const at = await landing(route, { lat: 0, lng: 0 }, { lat: 10, lng: 0 });
    expect(at!.lat).toBeGreaterThan(9);
    expect(at!.lat).toBeLessThanOrEqual(9.5);
  });
  it('none when even the first step is off the network', async () => {
    const { landing } = await import('../osrm');
    expect(await landing(async () => ({ ok: false }), { lat: 0, lng: 0 }, { lat: 10, lng: 0 })).toBeNull();
  });
});
