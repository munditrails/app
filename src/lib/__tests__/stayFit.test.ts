import { describe, it, expect } from 'vitest';
import { stayFit, classify, toItem, sleepsInVehicle, utilityTags } from '../overpass';

describe('places to stay that fit the trip', () => {
  it('puts aires and campsites first for a campervan, hotels last', () => {
    const aire = stayFit({ tourism: 'caravan_site' }, '', 'campervan');
    const parking = stayFit({ amenity: 'parking', motorhome: 'designated' }, '', 'campervan');
    const camp = stayFit({ tourism: 'camp_site' }, '', 'campervan');
    const hotel = stayFit({ tourism: 'hotel', stars: '4' }, '', 'campervan');
    expect(aire).toBeGreaterThan(parking);
    expect(parking).toBeGreaterThan(camp);
    expect(camp).toBeGreaterThan(hotel);
  });
  it('follows the budget', () => {
    expect(stayFit({ tourism: 'hostel' }, 'shoestring')).toBeGreaterThan(stayFit({ tourism: 'hotel', stars: '5' }, 'shoestring'));
    expect(stayFit({ tourism: 'hotel', stars: '4' }, 'comfort')).toBeGreaterThan(stayFit({ tourism: 'hostel' }, 'comfort'));
    expect(stayFit({ tourism: 'guest_house' }, 'mid')).toBeGreaterThan(stayFit({ tourism: 'hotel', stars: '5' }, 'mid'));
  });
  it('knows motorhome parkings, dump stations and LPG', () => {
    expect(classify({ amenity: 'parking', motorhome: 'yes', name: 'Aire' })).toBe('stay');
    expect(classify({ amenity: 'parking', name: 'Car park' })).toBeNull();
    expect(classify({ amenity: 'sanitary_dump_station' })).toBe('water');
    const fuel = toItem({ type: 'node', id: 1, lat: 1, lon: 2, tags: { amenity: 'fuel', 'fuel:lpg': 'yes', name: 'Galp' } }, 'water')!;
    expect(fuel.description).toContain('LPG');
    const free = toItem({ type: 'node', id: 2, lat: 1, lon: 2, tags: { amenity: 'parking', motorhome: 'designated', fee: 'no', name: 'Aire de Nazaré' } }, 'stay')!;
    expect(free.description).toMatch(/Motorhome parking · free/);
    expect(free.stayKind).toBe('camping');
  });
  it('gives campervans, 4x4s and overland trucks the camper utilities', () => {
    expect(sleepsInVehicle('campervan') && sleepsInVehicle('4x4') && !sleepsInVehicle('motorcycle')).toBe(true);
    expect(utilityTags('DRIVING', 'campervan')).toEqual(expect.arrayContaining(['sanitary_dump_station', 'shower', 'water_point']));
  });
});
