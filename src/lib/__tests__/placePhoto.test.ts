import { describe, it, expect, vi, afterEach } from 'vitest';
import { placePhoto } from '../journeyBuild';

const thumb = (file: string) => ({ source: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${file}/320px-${file}` });
const PAGES: Record<string, unknown> = {
  Bonito: { title: 'Bonito', type: 'standard', thumbnail: thumb('Fish.jpg') }, // the fish: no coordinates
  'Bonito,_Mato_Grosso_do_Sul': { title: 'Bonito, Mato Grosso do Sul', type: 'standard', coordinates: { lat: -21.12, lon: -56.48 }, thumbnail: thumb('Bonito_town.jpg') },
  'Évora': { title: 'Évora', type: 'standard', coordinates: { lat: 38.567, lon: -7.9 }, thumbnail: thumb('Evora.jpg') },
};
function fakeWiki(url: string) {
  if (url.includes('list=geosearch')) return { query: { geosearch: [{ title: 'Rio Formoso' }, { title: 'Bonito, Mato Grosso do Sul' }] } };
  const title = decodeURIComponent(url.split('/page/summary/')[1]);
  return PAGES[title];
}
afterEach(() => vi.unstubAllGlobals());

describe('placePhoto', () => {
  it('a photo of the town near the stop, not of a fish with the same name', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { const d = fakeWiki(String(url)); return { ok: Boolean(d), json: async () => d }; }));
    const p = await placePhoto('Bonito, Brazil', [-21.13, -56.48]);
    expect(p?.page).toBe('Bonito, Mato Grosso do Sul');
    expect(p?.source).toContain('Bonito_town.jpg');
  });
  it('the plain name when its article is the place', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { const d = fakeWiki(String(url)); return { ok: Boolean(d), json: async () => d }; }));
    expect((await placePhoto('Évora, Portugal', [38.57, -7.91]))?.page).toBe('Évora');
  });
  it('none rather than a far-away place of the same name', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { const d = String(url).includes('geosearch') ? { query: { geosearch: [] } } : fakeWiki(String(url)); return { ok: Boolean(d), json: async () => d }; }));
    expect(await placePhoto('Évora, Brazil', [-10, -50])).toBeUndefined();
  });
});
