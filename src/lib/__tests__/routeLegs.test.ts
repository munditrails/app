import { describe, it, expect, vi, afterEach } from 'vitest';
import { routeLegs } from '../journeyBuild';

type Pt = [number, number];
const SANTAREM: Pt = [-2.443, -54.708], BELEM: Pt = [-1.456, -48.49], SAO_LUIS: Pt = [-2.53, -44.3], ITAITUBA: Pt = [-4.276, -55.98];
// A fake routing service: the walking profile (which takes ferries) knows the Amazon riverboat; cars only roads.
function fake(url: string) {
  const foot = url.includes('routed-foot');
  const lngLat = url.match(/\/(-?[\d.]+),(-?[\d.]+);(-?[\d.]+),(-?[\d.]+)\?/)!.slice(1).map(Number);
  const from: Pt = [lngLat[1], lngLat[0]], to: Pt = [lngLat[3], lngLat[2]];
  const line = [[from[1], from[0]], [(from[1] + to[1]) / 2, (from[0] + to[0]) / 2 + 0.3], [to[1], to[0]]];
  let km = 0, ferry = 0;
  if (foot && from[1] === SANTAREM[1]) { km = 864; ferry = 856; }
  else if (foot) { km = 5700; ferry = 800; }
  else { km = from[1] === BELEM[1] ? 793 : 366; }
  return { ok: true, json: async () => ({ routes: [{ distance: km * 1000, geometry: { coordinates: line }, legs: [{ steps: [{ mode: 'ferry', distance: ferry * 1000 }] }] }] }) };
}
afterEach(() => vi.unstubAllGlobals());

describe('journey lines (routeLegs)', () => {
  it('boats follow the river line when the map has one; a ferry leg with none goes by road; else a curve', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u: string) => fake(u)));
    const legs = await routeLegs([{ at: ITAITUBA }, { at: SANTAREM, by: 'boat' }, { at: BELEM, by: 'boat' }, { at: SAO_LUIS, by: 'ferry' }]);
    expect(legs.map(l => l.km)).toEqual([248, 864, 793]);
    // Itaituba→Santarém: no river line known (the walking route is a huge detour), so the gentle curve of the straight distance.
    expect(legs[1].line).toHaveLength(3);
    expect(legs[2].line).toHaveLength(3);
  });
});
