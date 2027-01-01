import { describe, it, expect } from 'vitest';
import { foldName, pickRemembered, placeId, type RememberedPlace } from '../placeMemory';

const floripa = { lat: -27.5954, lng: -48.548 };
const entries: RememberedPlace[] = [
  { name: 'coqueiros', label: 'Coqueiros, Florianópolis, Brazil', lat: -27.6, lng: -48.57, n: 3 },
  { name: 'coqueiros', label: 'Coqueiros do Sul, Brazil', lat: -28.12, lng: -52.78, n: 1 },
  { name: 'praia mole', label: 'Praia Mole, Florianópolis, Brazil', lat: -27.6, lng: -48.43, n: 1 },
];

describe('place memory', () => {
  it('folds names the same way whatever the accents and the rest of the address', () => {
    expect(foldName('Jurerê, Florianópolis, Brazil')).toBe('jurere');
    expect(foldName('  Praia   Mole ')).toBe('praia mole');
  });
  it('recalls the entry of that name near the trip, not a namesake far away', () => {
    expect(pickRemembered(entries, 'Coqueiros, Brazil', floripa, 60)?.label).toBe('Coqueiros, Florianópolis, Brazil');
    expect(pickRemembered(entries, 'Praia Mole', floripa, 60)?.label).toBe('Praia Mole, Florianópolis, Brazil');
    expect(pickRemembered(entries, 'Campeche', floripa, 60)).toBeNull();
    expect(pickRemembered(entries, 'Coqueiros', { lat: 38.7, lng: -9.1 }, 150)).toBeNull();
  });
  it('keeps one id per name and region', () => {
    expect(placeId({ name: 'praia mole', lat: -27.6, lng: -48.43 })).toBe('praia-mole@-28,-48');
  });
});
