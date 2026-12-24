import { describe, expect, it } from 'vitest';
import { placeCountry } from '../placeCountry';

describe('placeCountry', () => {
  it('shows Gaza and West Bank places as the Palestinian Territories', () => {
    expect(placeCountry('Gaza', 'Israel', [31.417, 34.333])).toBe('Palestinian Territories');
    expect(placeCountry('Khan Younis', 'Israel')).toBe('Palestinian Territories');
    expect(placeCountry('Jenin', 'Israel')).toBe('Palestinian Territories');
    expect(placeCountry('Somewhere', 'Israel', [31.3, 34.3])).toBe('Palestinian Territories');
    expect(placeCountry('Anything', 'Whatever', undefined, 'GZ')).toBe('Palestinian Territories');
  });
  it('leaves other places as the feed has them', () => {
    expect(placeCountry('Jerusalem', 'Israel', [31.794, 35.226])).toBe('Israel');
    expect(placeCountry('Sderot', 'Israel', [31.525, 34.596])).toBe('Israel');
    expect(placeCountry('Helsinki', 'Finland', [60.17, 24.94])).toBe('Finland');
  });
});

import { withoutOldNews } from '../../../server/safety';
describe('withoutOldNews', () => {
  it('leaves out news older than a day and hazards that ended', () => {
    const now = Date.parse('2026-12-24T12:00:00Z');
    const d = { updated: '2026-12-06T12:00:00Z', adviceUpdated: '', sources: [], countries: [], areas: [],
      incidents: [{ last: '20261206110000' }, { last: '20261224090000' }] as any,
      events: [{ to: '2026-12-04T00:00:00' }, { to: '2026-12-30T00:00:00' }, { to: '' }] as any };
    const r = withoutOldNews(d as any, now)!;
    expect(r.incidents).toHaveLength(1);
    expect(r.events).toHaveLength(2);
  });
});
