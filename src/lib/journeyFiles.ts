// Reading what a traveller shares in "Add your journey", in the browser: GPX/KML/KMZ tracks (their own line, used to draw
// the legs, plus a short summary for the AI), Word documents (.docx, to text), text and web pages; PDFs and photos go to
// the AI as they are.
type Pt = [number, number];

export interface TrackFile { name: string; tracks: Pt[][]; summary: string }
export type ReadFile =
  | { kind: 'track'; name: string; tracks: Pt[][]; text: string }
  | { kind: 'text'; name: string; text: string }
  | { kind: 'binary'; name: string; mimeType: string; data: string };

const decodeXml = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&');
const tagText = (xml: string, tag: string) => { const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`)); return m ? decodeXml(m[1]).trim() : ''; };
const attr = (tag: string, name: string) => { const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`)); return m ? Number(m[1]) : NaN; };
const ok = (p: Pt) => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;

interface Parsed { tracks: Pt[][]; times: (string | undefined)[][]; points: { name: string; at: Pt }[]; name: string }

/** GPX: tracks (each segment a line), routes, and named waypoints. */
export function parseGpx(xml: string): Parsed {
  const tracks: Pt[][] = [], times: (string | undefined)[][] = [];
  const line = (block: string, tag: string) => {
    const pts: Pt[] = [], ts: (string | undefined)[] = [];
    for (const m of block.matchAll(new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g'))) {
      const p: Pt = [attr(m[1], 'lat'), attr(m[1], 'lon')];
      if (ok(p)) { pts.push(p); ts.push(m[2] ? tagText(m[2], 'time') || undefined : undefined); }
    }
    if (pts.length >= 2) { tracks.push(pts); times.push(ts); }
  };
  for (const seg of xml.matchAll(/<trkseg\b[^>]*>([\s\S]*?)<\/trkseg>/g)) line(seg[1], 'trkpt');
  for (const rte of xml.matchAll(/<rte\b[^>]*>([\s\S]*?)<\/rte>/g)) line(rte[1], 'rtept');
  const points = [...xml.matchAll(/<wpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/wpt>)/g)]
    .map(m => ({ name: m[2] ? tagText(m[2], 'name') : '', at: [attr(m[1], 'lat'), attr(m[1], 'lon')] as Pt }))
    .filter(w => ok(w.at));
  const meta = xml.match(/<(?:metadata|trk)\b[^>]*>([\s\S]*?)<\/(?:metadata|trk)>/);
  return { tracks, times, points, name: meta ? tagText(meta[1], 'name') : '' };
}

/** KML: LineStrings and gx:Tracks as lines, Points with names as places. */
export function parseKml(xml: string): Parsed {
  const tracks: Pt[][] = [], times: (string | undefined)[][] = [], points: { name: string; at: Pt }[] = [];
  const coords = (s: string) => s.trim().split(/\s+/).map(c => c.split(',').map(Number)).map(([lng, lat]) => [lat, lng] as Pt).filter(ok);
  for (const m of xml.matchAll(/<LineString\b[^>]*>([\s\S]*?)<\/LineString>/g)) {
    const pts = coords(tagText(m[1], 'coordinates'));
    if (pts.length >= 2) { tracks.push(pts); times.push(pts.map(() => undefined)); }
  }
  for (const m of xml.matchAll(/<gx:Track\b[^>]*>([\s\S]*?)<\/gx:Track>/g)) {
    const pts = [...m[1].matchAll(/<gx:coord>([^<]+)<\/gx:coord>/g)].map(c => c[1].trim().split(/\s+/).map(Number)).map(([lng, lat]) => [lat, lng] as Pt).filter(ok);
    const ts = [...m[1].matchAll(/<when>([^<]+)<\/when>/g)].map(w => w[1].trim());
    if (pts.length >= 2) { tracks.push(pts); times.push(pts.map((_, i) => ts[i])); }
  }
  for (const m of xml.matchAll(/<Placemark\b[^>]*>([\s\S]*?)<\/Placemark>/g)) {
    const pt = m[1].match(/<Point\b[^>]*>([\s\S]*?)<\/Point>/);
    if (pt) { const at = coords(tagText(pt[1], 'coordinates'))[0]; if (at) points.push({ name: tagText(m[1], 'name'), at }); }
  }
  return { tracks, times, points, name: tagText(xml.replace(/<Placemark[\s\S]*$/, ''), 'name') };
}

const kmBetween = (a: Pt, b: Pt) => {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b[0] - a[0]) / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(r(b[1] - a[1]) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};
const fix = (p: Pt) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`;

/** What the AI reads of a track: its length, start and end, points along it (with dates when the file has them), places. */
export function trackSummary(fileName: string, p: Parsed): string {
  const lines = [`GPS track file "${fileName}"${p.name ? ` (${p.name})` : ''}: ${p.tracks.length} line(s).`];
  p.tracks.slice(0, 20).forEach((t, k) => {
    let km = 0;
    for (let i = 1; i < t.length; i++) km += kmBetween(t[i - 1], t[i]);
    const ts = p.times[k] || [];
    const step = Math.max(1, Math.floor(t.length / 25));
    const along = t.filter((_, i) => i % step === 0 || i === t.length - 1)
      .map((pt, j) => { const i = Math.min(j * step, t.length - 1); return `${fix(pt)}${ts[i] ? ` (${ts[i].slice(0, 10)})` : ''}`; });
    lines.push(`Line ${k + 1}: ${Math.round(km)} km. Points along it (lat,lng${ts.some(Boolean) ? ', date' : ''}): ${along.join('; ')}`);
  });
  if (p.points.length) lines.push(`Named places: ${p.points.slice(0, 60).map(w => `${w.name || '(no name)'} ${fix(w.at)}`).join('; ')}`);
  return lines.join('\n');
}

/** Files in a zip (KMZ, DOCX), with the browser's own decompression. */
export async function unzip(bytes: Uint8Array, want: (name: string) => boolean): Promise<Record<string, string>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not a zip file');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const out: Record<string, string> = {};
  for (let n = 0; n < count; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) break;
    const method = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true), extraLen = view.getUint16(at + 30, true), commentLen = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
    at += 46 + nameLen + extraLen + commentLen;
    if (!want(name)) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + size);
    if (method === 0) out[name] = new TextDecoder().decode(raw);
    else if (method === 8) {
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      out[name] = await new Response(stream).text();
    }
  }
  return out;
}

/** The text of a Word document (.docx): paragraphs, line breaks and tabs kept. */
export function docxXmlText(xml: string): string {
  return decodeXml(xml.replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*\/>/g, '\n').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, ''))
    .replace(/\n{3,}/g, '\n\n').trim();
}

const base64 = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** One shared file, ready for the chat. Throws a short message for what can't be read. */
export async function readJourneyFile(file: File): Promise<ReadFile> {
  const name = file.name, lower = name.toLowerCase();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const text = () => new TextDecoder().decode(bytes);
  const track = (p: Parsed): ReadFile => {
    if (!p.tracks.length && !p.points.length) throw new Error(`No track or places found in ${name}.`);
    // Places only (no line): joined in their order, so the legs can still follow them.
    return { kind: 'track', name, tracks: p.tracks, text: trackSummary(name, p) };
  };
  if (lower.endsWith('.gpx')) return track(parseGpx(text()));
  if (lower.endsWith('.kml')) return track(parseKml(text()));
  if (lower.endsWith('.kmz')) {
    const files = await unzip(bytes, n => n.toLowerCase().endsWith('.kml'));
    const kml = Object.values(files)[0];
    if (!kml) throw new Error(`No map inside ${name}.`);
    return track(parseKml(kml));
  }
  if (lower.endsWith('.docx')) {
    const files = await unzip(bytes, n => n === 'word/document.xml');
    const body = files['word/document.xml'];
    if (!body) throw new Error(`Couldn't read ${name}.`);
    return { kind: 'text', name, text: docxXmlText(body) };
  }
  if (lower.endsWith('.doc') || lower.endsWith('.pages') || lower.endsWith('.odt')) {
    throw new Error(`${name}: save it as .docx or PDF and send that.`);
  }
  if (/\.(txt|md|csv|html?|json)$/.test(lower) || file.type.startsWith('text/')) {
    const t = text();
    return { kind: 'text', name, text: /\.html?$/.test(lower) ? t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') : t };
  }
  if (file.type === 'application/pdf' || lower.endsWith('.pdf') || file.type.startsWith('image/')) {
    return { kind: 'binary', name, mimeType: file.type || 'application/pdf', data: base64(bytes) };
  }
  throw new Error(`${name}: send a PDF, Word (.docx), text, GPX, KML or KMZ file, or a photo.`);
}
