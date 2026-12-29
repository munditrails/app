import { describe, it, expect, vi, afterEach } from 'vitest';
import { deflateRawSync } from 'zlib';
import { docxXmlText, parseGpx, parseKml, readJourneyFile, trackSummary, unzip } from '../journeyFiles';
import { routeLegs, trackPiece } from '../journeyBuild';
import { withEdits } from '../../components/AddJourneyChat';

const GPX = `<?xml version="1.0"?><gpx><metadata><name>Brazil 2024</name></metadata>
<wpt lat="-2.443" lon="-54.708"><name>Santarém</name></wpt>
<trk><name>Day 1</name><trkseg>
<trkpt lat="-4.276" lon="-55.98"><time>2024-07-31T10:00:00Z</time></trkpt>
<trkpt lon="-55.5" lat="-3.6"><time>2024-08-02T10:00:00Z</time></trkpt>
<trkpt lat="-2.443" lon="-54.708"/>
</trkseg></trk></gpx>`;
const KML = `<kml><Document><name>Trip</name>
<Placemark><name>Start</name><Point><coordinates>-9.14,38.72,0</coordinates></Point></Placemark>
<Placemark><LineString><coordinates>-9.14,38.72,0 -8.6,40.2,0 -8.61,41.15,0</coordinates></LineString></Placemark>
</Document></kml>`;

/** A tiny zip with one deflated file (what .docx and .kmz are). */
function zip(name: string, text: string): Uint8Array {
  const data = deflateRawSync(Buffer.from(text)), nameB = Buffer.from(name);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt16LE(nameB.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(data.length, 20); central.writeUInt16LE(nameB.length, 28); central.writeUInt32LE(0, 42);
  const cdStart = local.length + nameB.length + data.length;
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(central.length + nameB.length, 12); end.writeUInt32LE(cdStart, 16);
  return new Uint8Array(Buffer.concat([local, nameB, data, central, nameB, end]));
}
afterEach(() => vi.unstubAllGlobals());

describe('journey files', () => {
  it('GPX: track (any attribute order), dates and named places', () => {
    const p = parseGpx(GPX);
    expect(p.tracks).toHaveLength(1);
    expect(p.tracks[0][1]).toEqual([-3.6, -55.5]);
    expect(p.points[0].name).toBe('Santarém');
    const text = trackSummary('brazil.gpx', p);
    expect(text).toContain('Brazil 2024');
    expect(text).toContain('(2024-07-31)');
    expect(text).toContain('Santarém -2.443,-54.708');
  });

  it('KML: lines and places', () => {
    const p = parseKml(KML);
    expect(p.tracks[0]).toEqual([[38.72, -9.14], [40.2, -8.6], [41.15, -8.61]]);
    expect(p.points[0]).toEqual({ name: 'Start', at: [38.72, -9.14] });
  });

  it('Word (.docx) and KMZ: read from the zip', async () => {
    const xml = '<w:document><w:body><w:p><w:r><w:t>Day 1: Lisbon &amp; Sintra</w:t></w:r></w:p><w:p><w:r><w:t>Day 2</w:t><w:tab/><w:t>Porto</w:t></w:r></w:p></w:body></w:document>';
    const files = await unzip(zip('word/document.xml', xml), n => n === 'word/document.xml');
    expect(docxXmlText(files['word/document.xml'])).toBe('Day 1: Lisbon & Sintra\nDay 2\tPorto');
    const kmz = new File([zip('doc.kml', KML)], 'trip.kmz');
    const read = await readJourneyFile(kmz);
    expect(read.kind).toBe('track');
    if (read.kind === 'track') expect(read.tracks[0]).toHaveLength(3);
    await expect(readJourneyFile(new File(['x'], 'old.doc'))).rejects.toThrow(/docx or PDF/);
  });

  it('a leg follows the traveller\'s track when it passes near both stops', () => {
    const t: [number, number][] = [[0, 0], [0, 0.5], [0.5, 0.5], [0.5, 1], [1, 1]];
    const piece = trackPiece([t], [0, 0.01], [0.5, 0.99])!;
    expect(piece.line.slice(1, -1)).toEqual([[0, 0], [0, 0.5], [0.5, 0.5], [0.5, 1]]);
    // Backwards along the track too.
    expect(trackPiece([t], [0.5, 0.99], [0, 0.01])!.line[1]).toEqual([0.5, 1]);
    expect(trackPiece([t], [5, 5], [0, 0])).toBeNull();
  });

  it('a ferry leg with no ferry line goes by road to a known ferry and across (Belém → São Luís via Cujupe)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u: string) => {
      if (u.includes('routed-foot')) return { ok: true, json: async () => ({ routes: [] }) };
      const [lng1, lat1, lng2, lat2] = u.match(/\/(-?[\d.]+),(-?[\d.]+);(-?[\d.]+),(-?[\d.]+)\?/)!.slice(1).map(Number);
      const around = Math.abs(lng1 + 48.49) < 0.01 && Math.abs(lng2 + 44.3) < 0.01; // straight Belém → São Luís
      const km = around ? 793 : Math.abs(lng2 + 44.5206) < 0.01 ? 541 : 12;
      return { ok: true, json: async () => ({ routes: [{ distance: km * 1000, geometry: { coordinates: [[lng1, lat1], [lng2, lat2]] }, legs: [] }] }) };
    }));
    const [leg] = await routeLegs([{ at: [-1.456, -48.49] }, { at: [-2.53, -44.3], by: 'ferry' }]);
    expect(leg.km).toBeLessThan(600);
    expect(leg.line.some(([lat, lng]) => Math.abs(lat + 2.505) < 0.01 && Math.abs(lng + 44.521) < 0.01)).toBe(true);
    // Marked as a ride: the road goes far round the bay, so riders took the ferry too.
    const [ride] = await routeLegs([{ at: [-1.456, -48.49] }, { at: [-2.53, -44.3] }]);
    expect(ride.km).toBeLessThan(600);
    expect(ride.by).toBe('ride');
  });

  it('hand edits go back into the draft the AI sees', () => {
    const draft = { title: 'T', who: 'W', when: '', vehicle: '', kind: 'moto', summary: 'S', sources: [],
      stops: [{ name: 'A', place: 'A, X', date: '', by: 'ride' as const, text: 'a' }, { name: 'B', place: 'B, X', date: '', by: 'ride' as const, text: 'b' }] };
    const shown = { title: 'New title', who: 'W', when: '1990', vehicle: '', summary: 'S',
      stops: [{ name: 'A', text: 'a', photo: { url: 'x' } }, { name: 'Bee', text: 'b!', by: 'boat', date: '3 May' }] } as never;
    const merged = withEdits(draft, shown)!;
    expect(merged.title).toBe('New title');
    expect(merged.stops[1]).toMatchObject({ name: 'Bee', place: 'B, X', by: 'boat', text: 'b!', date: '3 May', noPhoto: true });
    expect(merged.stops[0].noPhoto).toBeUndefined();
  });
});

import { mainScript } from '../install';
describe('new version check', () => {
  it('finds the main script of a built page', () => {
    expect(mainScript('<script type="module" crossorigin src="/assets/index-AbC_12-x.js"></script>')).toBe('/assets/index-AbC_12-x.js');
    expect(mainScript('<script type="module" src="/src/main.tsx"></script>')).toBeNull();
  });
});

import { legsToRedraw } from '../journeyBuild';
describe('redrawing after hand edits', () => {
  const legs = [{ by: 'ride', km: 10, line: [] }, { by: 'ride', km: 789, line: [] }, { by: 'ferry', km: 50, line: [], via: 'A|B' }] as never[];
  it('only the legs whose way of travel or ferry changed; none changed, all', () => {
    expect(legsToRedraw([{}, {}, { by: 'ferry' }, { by: 'ferry', ferry: { from: 'A', to: 'B' } }], legs)).toEqual([1]);
    expect(legsToRedraw([{}, {}, {}, { by: 'ferry', ferry: { from: 'A', to: 'C' } }], legs)).toEqual([2]);
    expect(legsToRedraw([{}, {}, {}, { by: 'ferry', ferry: { from: 'A', to: 'B' } }], legs)).toEqual([0, 1, 2]);
  });
  it('a leg with its two ferry terminals: road, the crossing, road', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u: string) => {
      const [lng1, lat1, lng2, lat2] = u.match(/\/(-?[\d.]+),(-?[\d.]+);(-?[\d.]+),(-?[\d.]+)\?/)!.slice(1).map(Number);
      return { ok: true, json: async () => ({ routes: [{ distance: (Math.abs(lng2 - lng1) + Math.abs(lat2 - lat1)) * 111000, geometry: { coordinates: [[lng1, lat1], [lng2, lat2]] }, legs: [] }] }) };
    }));
    const [leg] = await routeLegs([{ at: [-1.456, -48.49] }, { at: [-2.53, -44.3], by: 'ferry', ferry: { from: 'Cujupe', to: 'Ponta da Espera', at: [[-2.5054, -44.5206], [-2.5355, -44.3556]] } }]);
    expect(leg.via).toBe('Cujupe|Ponta da Espera');
    expect(leg.line.some(([lat, lng]) => lat === -2.5054 && lng === -44.5206)).toBe(true);
  });
});
