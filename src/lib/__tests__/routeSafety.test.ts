import { describe, expect, it } from 'vitest';
import { routeSafety, routeSafetyFrom, sample } from '../routeSafety';
import type { SafetyData } from '../../../server/safety';

const data = (over: Partial<SafetyData> = {}): SafetyData => ({
  updated: '', adviceUpdated: '', sources: [],
  countries: [
    { name: 'Morocco', at: [31.8, -7.1], level: 2, reports: [], recent: false, areas: 0 },
    { name: 'Western Sahara', at: [24.2, -12.9], level: 3, reports: [], recent: false, areas: 1 },
    { name: 'Spain', at: [40, -4], level: 1, reports: [], recent: false, areas: 0 },
  ],
  areas: [
    { country: 'Western Sahara', name: 'Berm area', at: [23.7, -14.8], level: 4, note: '', updated: '', url: '' },
    { country: 'Mali', name: 'Far away', at: [17, -1], level: 4, note: '', updated: '', url: '' },
  ],
  incidents: [{ at: [35.76, -5.83], place: 'Tangier', country: 'Morocco', kind: 'Riot / violent protest', events: 3, sources: 3, links: [], last: '' }],
  events: [],
  ...over,
});

// Lisbon → Seville → Tarifa (ferry) → Tangier → Marrakesh → Dakhla → Nouakchott → Dakar, as straight pieces.
const path: [number, number][] = [[38.72, -9.14], [37.39, -5.98], [36.01, -5.6], [35.76, -5.83], [31.63, -8.0], [28.5, -11.3], [23.7, -15.9], [21.0, -17.0], [18.08, -15.97], [14.69, -17.44]];

describe('route safety', () => {
  it('lists the countries crossed in order, with the advice found', async () => {
    const r = await routeSafety([path], data());
    const names = r.countries.map(c => c.name);
    expect(names.slice(0, 2)).toEqual(['Portugal', 'Spain']);
    expect(names).toContain('Morocco');
    expect(names).toContain('Western Sahara');
    expect(names).toContain('Mauritania');
    expect(names[names.length - 1]).toBe('Senegal');
    expect(names.indexOf('Morocco')).toBeLessThan(names.indexOf('Mauritania'));
    expect(r.countries.find(c => c.name === 'Western Sahara')?.country?.level).toBe(3);
    expect(r.worst).toBe(4); // the area near the route
    expect(r.areas.map(a => a.area.name)).toEqual(['Berm area']);
    expect(r.incidents.map(i => i.incident.place)).toEqual(['Tangier']);
  });
  it('samples long straight pieces', () => {
    expect(sample([[[0, 0], [0, 1]]], 5).length).toBeGreaterThan(20);
  });
  it('nothing on the route: no warnings', () => {
    const r = routeSafetyFrom([[48.85, 2.35]], data({ areas: [], incidents: [] }), () => 'France');
    expect(r.countries).toEqual([{ name: 'France', country: undefined, index: -1 }]);
    expect(r.worst).toBe(0);
  });
});
