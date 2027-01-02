import { describe, it, expect } from 'vitest';
import { loopRadiusKm } from '../tripBuilder';

describe('loopRadiusKm', () => {
  it('uses half the planned distance when days and daily distance are known', () => {
    expect(loopRadiusKm({ days: 3, dailyKm: 40 }, [5, 10, 800])).toBe(60);
    expect(loopRadiusKm({ days: 1, dailyKm: 20 }, [])).toBe(30);
  });
  it('otherwise three times the median distance, at least 60 km, so a far namesake stands out', () => {
    // Florianópolis island places 4-22 km from the start, plus a namesake 500 km away.
    expect(loopRadiusKm({ days: 0, dailyKm: 0 }, [10, 12, 17, 12, 4, 500])).toBe(60);
    // A big loop (round a country): its places are hundreds of km out, so the radius grows with them.
    expect(loopRadiusKm({ days: 0, dailyKm: 0 }, [150, 300, 420, 380, 200])).toBe(900);
  });
});
