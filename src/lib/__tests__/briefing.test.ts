import { describe, it, expect } from 'vitest';
import { journeysAlong, journeysItem, altitudeItem, bordersItem, briefing, daysItem, ferriesItem, fuelItem, fuelQueries, longestFuelGap, safetyItem, weatherItem } from '../briefing';
import type { RouteLeg } from '../../types';
import type { Borders } from '../borders';

const leg = (km: number, extra: Partial<RouteLeg> = {}): RouteLeg => ({ from: 'a', to: 'b', distance: '', duration: '', distanceMeters: km * 1000, ...extra });

describe('weatherItem', () => {
  const base = { min: 10, max: 24, wet: [], showery: [], windy: [], hot: [], cold: [] };
  it('fine weather is ok', () => expect(weatherItem(base, 5, false)).toMatchObject({ level: 'ok', vars: { min: 10, max: 24 } }));
  it('very hot needs preparing', () => expect(weatherItem({ ...base, max: 41, hot: [2, 3] }, 5, false)).toMatchObject({ level: 'prepare', vars: { days: '2, 3' } }));
  it('often wet is a note', () => expect(weatherItem({ ...base, wet: [1, 2, 3] }, 6, false)?.vars?.notes).toBe('often wet'));
  it('no data, no item', () => expect(weatherItem(null, 5, false)).toBeNull());
});

describe('safetyItem', () => {
  const s = (levels: number[], areas = 0) => ({
    countries: levels.map((level, i) => ({ name: `C${i}`, index: i, country: { level } as any })),
    areas: Array.from({ length: areas }, () => ({ area: { country: 'C0' } as any, index: 0, km: 1 })), incidents: [], events: [], worst: Math.max(...levels),
  });
  it('level 4 is serious', () => expect(safetyItem(s([1, 4]))).toMatchObject({ level: 'serious', vars: { list: 'C1' } }));
  it('areas need preparing', () => expect(safetyItem(s([1], 1))?.level).toBe('prepare'));
  it('nothing is ok', () => expect(safetyItem(s([1, 1]))?.level).toBe('ok'));
});

describe('bordersItem', () => {
  const b = (checklist: Borders['checklist'], crossings = 2): Borders => ({ rows: [], checklist, crossings });
  it('no borders, no item', () => expect(bordersItem(b([], 0), 'PT')).toBeNull());
  it('visas to get', () => expect(bordersItem(b([{ id: 'evisa', countries: ['MR'] }]), 'PT')).toMatchObject({ level: 'prepare', vars: { list: 'MR' } }));
  it('no passport chosen', () => expect(bordersItem(b([]), '')?.level).toBe('note'));
  it('no entry is serious', () => expect(bordersItem(b([{ id: 'no-entry', countries: ['XX'] }]), 'PT')?.level).toBe('serious'));
});

describe('altitude, days, ferries', () => {
  it('flags high days', () => {
    expect(altitudeItem([leg(100, { profile: [3000, 4200, 3900] }), leg(100, { profile: [500] })])).toMatchObject({ level: 'prepare', vars: { m: 4200, days: '1' } });
    expect(altitudeItem([leg(100, { profile: [800, 1200] })])).toBeNull();
  });
  it('long days depend on the way of travel', () => {
    expect(daysItem([leg(80), leg(150)], 'BICYCLING')).toMatchObject({ vars: { days: '2' } });
    expect(daysItem([leg(80), leg(150)], 'DRIVING')).toBeNull();
    expect(daysItem([leg(500)], 'DRIVING', 'motorcycle')?.level).toBe('prepare');
  });
  it('ferries', () => expect(ferriesItem([leg(10), leg(90, { ferryKm: 40 })])).toMatchObject({ vars: { days: '2' } }));
});

describe('fuel', () => {
  // A straight line north along a meridian: 0.01° ≈ 1.11 km.
  const line: [number, number][] = Array.from({ length: 501 }, (_, i) => [i * 0.01, 0]);
  it('finds the longest stretch between stations near the route', () => {
    const { gap, totalKm } = longestFuelGap(line, [[1, 0.001], [2.5, 0], [4.5, 0.5 /* 55 km off the route */]]);
    expect(Math.round(totalKm)).toBe(556);
    expect(gap.fromKm).toBe(278);
    expect(gap.km).toBe(278);
  });
  it('rates the gap against the range', () => {
    expect(fuelItem({ km: 240, fromKm: 300, toKm: 540 }, 250, () => 3)?.level).toBe('serious');
    expect(fuelItem({ km: 190, fromKm: 300, toKm: 490 }, 250, () => 3)?.level).toBe('prepare');
    expect(fuelItem({ km: 90, fromKm: 0, toKm: 90 }, 250, () => 1)?.level).toBe('ok');
  });
  it('splits long routes into several queries', () => {
    const long: [number, number][] = Array.from({ length: 2001 }, (_, i) => [i * 0.01, 0]);
    const q = fuelQueries([long]);
    expect(q.length).toBeGreaterThan(1);
    expect(q[0]).toContain('around:3000,');
  });
});

describe('briefing', () => {
  it('the worst item gives the verdict and comes first', () => {
    const b = briefing([{ id: 'weather', level: 'ok', text: '' }, null, { id: 'borders', level: 'prepare', text: '' }]);
    expect(b.verdict).toBe('prepare');
    expect(b.items[0].id).toBe('borders');
  });
});

describe('journeysAlong', () => {
  const route: [number, number][] = Array.from({ length: 101 }, (_, i) => [40 + i * 0.02, -8]); // ~222 km north
  const j = (id: string, line: [number, number][]) => ({ id, title: `${id}: a journey`, kind: 'bike', overview: [line],
    bbox: [Math.min(...line.map(p => p[1])), Math.min(...line.map(p => p[0])), Math.max(...line.map(p => p[1])), Math.max(...line.map(p => p[0]))] as [number, number, number, number] });
  it('finds journeys that run along the route, not ones that only cross it', () => {
    const along = j('along', [[39.5, -8.1], [42.5, -8.1]]);
    const across = j('across', [[41, -12], [41, -4]]);
    const far = j('far', [[50, 10], [52, 12]]);
    const out = (journeysAlong(route, [across, far, along]));
    expect(out.map(x => x.id)).toEqual(['along']);
    expect(out[0].sharedKm).toBeGreaterThan(200);
  });
  it('item lists titles before the colon', () => {
    expect(journeysItem([{ id: 'a', title: 'Camino Francés: Saint-Jean to Santiago', kind: 'walk', sharedKm: 100 }])?.vars?.list).toBe('Camino Francés');
  });
});
