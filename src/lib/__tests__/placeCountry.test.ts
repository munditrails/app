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
