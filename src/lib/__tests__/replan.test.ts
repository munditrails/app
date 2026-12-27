import { describe, it, expect } from 'vitest';
import { ahead, howWords, nearestPlace, replanRequest, vehicleOf } from '../replan';
import type { ScheduleDay } from '../schedule';

const base = { here: 'Évora', destination: 'Faro, Portugal', travelMode: 'DRIVING', vehicle: 'motorcycle', stops: ['Beja, Portugal', 'Mértola, Portugal'], days: 2 };

describe('replan', () => {
  it('how they travel', () => {
    expect(howWords('BICYCLING')).toBe('by bike');
    expect(howWords('DRIVING', 'motorcycle_2up')).toBe('by motorcycle');
    expect(howWords('DRIVING', '')).toBe('by car');
  });

  it('stops ahead and days left (rest days count)', () => {
    const schedule: ScheduleDay[] = [{ kind: 'ride', legIndex: 0 }, { kind: 'ride', legIndex: 1 }, { kind: 'rest', stopIndex: 1 }, { kind: 'ride', legIndex: 2 }];
    const r = ahead({ waypoints: [{ location: 'A' }, { location: 'B' }] as any }, schedule, 1);
    expect(r.stops).toEqual(['B']);
    expect(r.daysLeft).toBe(3);
  });

  it('behind schedule: from here, in the days left, dropping stops that no longer fit', () => {
    const q = replanRequest({ ...base, kind: 'behind' });
    expect(q).toContain('near Évora');
    expect(q).toContain('From Évora to Faro, Portugal by motorcycle in 2 days');
    expect(q).toContain('through Beja, Mértola if they still fit');
  });

  it('skip the next stop', () => {
    const q = replanRequest({ ...base, kind: 'skip' });
    expect(q).toContain('skipping Beja');
    expect(q).toContain('through Mértola');
  });

  it('avoid a country', () => {
    const q = replanRequest({ ...base, kind: 'avoid', country: 'Spain' });
    expect(q).toContain("can't go through Spain");
    expect(q).toContain('avoiding Spain completely');
  });

  it('own words are kept, and cut to a sensible length', () => {
    const q = replanRequest({ ...base, kind: 'other', text: 'Add a day at the beach. '.repeat(50) });
    expect(q).toContain('Add a day at the beach.');
    expect(q.length).toBeLessThan(800);
  });
});

describe('replan helpers', () => {
  it('vehicle from the kind of riding', () => {
    expect(vehicleOf({ style: { ride: 'adventure' } } as any)).toBe('motorcycle');
    expect(vehicleOf({ vehicle: 'campervan', style: { ride: 'adventure' } } as any)).toBe('campervan');
    expect(vehicleOf({} as any)).toBe('');
  });
  it('nearest place on the trip, without "Near"', () => {
    expect(nearestPlace({ lat: 38.57, lng: -7.91 }, [{ name: 'Lisbon, Portugal', at: { lat: 38.72, lng: -9.14 } }, { name: 'Near Évora', at: { lat: 38.57, lng: -7.9 } }])).toBe('Évora');
  });
  it('drops "Near" from stops', () => {
    expect(replanRequest({ ...base, kind: 'behind', stops: ['Near Serpa', 'Mértola'] })).toContain('through Serpa, Mértola');
  });
});

describe('stopsAheadOf', () => {
  it('drops stops already passed', async () => {
    const { stopsAheadOf } = await import('../replan');
    const line = Array.from({ length: 100 }, (_, i) => ({ lat: 38, lng: -9 + i * 0.02 }));
    const stops = [{ name: 'A', at: { lat: 38, lng: -8.8 } }, { name: 'B', at: { lat: 38, lng: -7.6 } }, { name: 'C' }];
    expect(stopsAheadOf([line], stops, { lat: 38.01, lng: -8.3 })).toEqual(['B', 'C']);
  });
});

describe('replan in Portuguese', () => {
  it('PT and BR wording', () => {
    const pt = replanRequest({ ...base, kind: 'behind', language: 'pt-PT' });
    expect(pt).toContain('Estou na estrada, perto de Évora');
    expect(pt).toContain('de mota em 2 dias');
    const br = replanRequest({ ...base, kind: 'skip', language: 'pt-BR' });
    expect(br).toContain('de moto');
    expect(br).toContain('sem passar por Beja');
    expect(replanRequest({ ...base, kind: 'avoid', country: 'Espanha', language: 'pt-PT' })).toContain('evitando Espanha por completo');
  });
});
