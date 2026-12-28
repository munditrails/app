// "Can I do this trip?": one short verdict for a planned route, from what the app already knows about it: the
// weather on those dates, safety advice, borders and visas, altitude, long days, ferries and (cars and motorbikes)
// stretches without fuel. Pure functions (tested); the card is components/TripBriefing.tsx.
import type { RouteLeg } from '../types';
import type { RouteSafety } from './routeSafety';
import type { Borders } from './borders';
import { distKm, sample } from './routeSafety';

type LatLng = [number, number];
export type Level = 'ok' | 'note' | 'prepare' | 'serious';
/** One line of the briefing. `text` and `todo` are English keys for t(), filled with `vars`. */
export interface BriefItem {
  id: 'weather' | 'safety' | 'borders' | 'altitude' | 'days' | 'ferries' | 'fuel' | 'journeys';
  level: Level;
  text: string;
  vars?: Record<string, string | number>;
  /** Something to do before leaving (for the list at the end). */
  todo?: string;
  todoVars?: Record<string, string | number>;
}
export interface Briefing { verdict: Level; items: BriefItem[] }

export interface WeatherFactsIn { min: number; max: number; wet: number[]; showery: number[]; windy: number[]; hot: number[]; cold: number[] }

const RANK: Record<Level, number> = { ok: 0, note: 1, prepare: 2, serious: 3 };
export const worse = (a: Level, b: Level): Level => (RANK[a] >= RANK[b] ? a : b);

/** "3, 4 and 7" style day lists (first five). */
export const dayList = (days: number[]) => (days.length > 5 ? `${days.slice(0, 5).join(', ')}…` : days.join(', '));

export function weatherItem(f: WeatherFactsIn | null, days: number, assumed: boolean): BriefItem | null {
  if (!f) return null;
  const range = { min: Math.round(f.min), max: Math.round(f.max) };
  if (f.hot.length && f.max >= 38) return { id: 'weather', level: 'prepare', text: 'Very hot: up to {max} (days {days}). Start at dawn, rest at midday, carry more water than you think.', vars: { ...range, days: dayList(f.hot) }, todo: 'Plan water and shade for the hot days.' };
  if (f.cold.length && f.min <= -5) return { id: 'weather', level: 'prepare', text: 'Freezing: down to {min} (days {days}). Winter gear, and check that passes are open.', vars: { ...range, days: dayList(f.cold) }, todo: 'Pack for freezing nights and check the passes are open.' };
  const notes: string[] = [];
  if (f.hot.length) notes.push('hot');
  if (f.cold.length) notes.push('cold');
  if (f.wet.length >= Math.max(2, days / 3)) notes.push('wet');
  if (f.windy.length >= Math.max(2, days / 3)) notes.push('windy');
  if (!notes.length) return { id: 'weather', level: 'ok', text: assumed ? 'Weather at this time of year: {min}–{max}, nothing extreme.' : 'Weather: {min}–{max}, nothing extreme.', vars: range };
  // `notes`: English phrases joined by "|", translated one by one by the card.
  return { id: 'weather', level: 'note', text: 'Weather: {min}–{max}; {notes}.', vars: { ...range, notes: notes.map(n => ({ hot: 'some hot days', cold: 'cold nights', wet: 'often wet', windy: 'often windy' })[n]).join('|') } };
}

export function safetyItem(s: RouteSafety | null): BriefItem | null {
  if (!s) return null;
  const top = (lvl: number) => s.countries.filter(c => (c.country?.level || 0) >= lvl).map(c => c.name);
  if (top(4).length) return { id: 'safety', level: 'serious', text: 'Official advice is against all travel to {list}.', vars: { list: top(4).join(', ') }, todo: 'Read the safety advice for {list} and think about another route.', todoVars: { list: top(4).join(', ') } };
  if (top(3).length) return { id: 'safety', level: 'serious', text: 'Advice against travel to {list} (all of it, or parts the route may cross).', vars: { list: top(3).join(', ') }, todo: 'Check that the route avoids the areas advised against in {list}; your insurance may not cover them.', todoVars: { list: top(3).join(', ') } };
  if (s.areas.length || top(2).length) return { id: 'safety', level: 'prepare', text: 'Warnings for parts of {list}: see Safety on this route.', vars: { list: [...new Set([...top(2), ...s.areas.map(a => a.area.country)])].join(', ') } };
  if (s.incidents.length || s.events.length) return { id: 'safety', level: 'note', text: 'No travel warnings; recent news or natural hazards near the route.' };
  return { id: 'safety', level: 'ok', text: 'No travel warnings on this route.' };
}

export function bordersItem(b: Borders | null, passport: string): BriefItem | null {
  if (!b || b.crossings === 0) return null;
  const ids = new Set(b.checklist.map(c => c.id));
  const list = (id: string) => (b.checklist.find(c => c.id === id) as { countries?: string[] } | undefined)?.countries || [];
  if (ids.has('no-entry')) return { id: 'borders', level: 'serious', text: 'Your passport is not admitted in {list}.', vars: { list: list('no-entry').join(', ') }, todo: 'Find another way round {list}.', todoVars: { list: list('no-entry').join(', ') } };
  if (!passport) return { id: 'borders', level: 'note', text: '{n} borders: choose your passport to check visas.', vars: { n: b.crossings } };
  const apply = [...list('visa'), ...list('evisa'), ...list('eta')];
  if (apply.length) return { id: 'borders', level: 'prepare', text: '{n} borders; visas or permits to get first: {list}.', vars: { n: b.crossings, list: apply.join(', ') } };
  return { id: 'borders', level: b.checklist.some(c => c.id !== 'vehicle-docs' && c.id !== 'schengen') ? 'note' : 'ok', text: '{n} borders, no visas to get in advance.', vars: { n: b.crossings } };
}

/** The highest point (m) of each leg, from the elevation profile filled after routing. */
export function altitudeItem(legs: RouteLeg[]): BriefItem | null {
  const highs = legs.map(l => (l.profile?.length ? Math.max(...l.profile) : -Infinity));
  const max = Math.max(...highs);
  if (!Number.isFinite(max) || max < 2500) return null;
  const days = highs.map((h, i) => (h >= 2500 ? i + 1 : 0)).filter(Boolean);
  if (max >= 3500) return { id: 'altitude', level: 'prepare', text: 'High altitude: up to {m} (days {days}). Go up slowly, watch for altitude sickness; engines lose power and nights are cold.', vars: { m: Math.round(max), days: dayList(days) }, todo: 'Plan acclimatisation days before the highest stretch.' };
  return { id: 'altitude', level: 'note', text: 'Up to {m} (days {days}): cooler, thinner air.', vars: { m: Math.round(max), days: dayList(days) } };
}

/** Days well over a normal day for the way of travel. */
export const LONG_DAY: Record<string, { km: number; climb?: number }> = { DRIVING: { km: 600 }, BICYCLING: { km: 130, climb: 2000 }, WALKING: { km: 35, climb: 1500 } };
export function daysItem(legs: RouteLeg[], travelMode: string, vehicle = ''): BriefItem | null {
  const rule = travelMode === 'DRIVING' && vehicle.startsWith('motorcycle') ? { km: 450 } : LONG_DAY[travelMode];
  if (!rule) return null;
  const long = legs.map((l, i) => ({ i: i + 1, km: (l.distanceMeters || 0) / 1000, climb: l.ascent || 0 }))
    .filter(d => d.km > rule.km || (rule.climb && d.climb > rule.climb));
  if (!long.length) return null;
  return { id: 'days', level: long.length > legs.length / 3 ? 'prepare' : 'note', text: 'Long days: {days}. Add a stop or a rest day if you can.', vars: { days: dayList(long.map(d => d.i)) } };
}

export function ferriesItem(legs: RouteLeg[]): BriefItem | null {
  const days = legs.map((l, i) => ((l.ferryKm || 0) > 0 ? i + 1 : 0)).filter(Boolean);
  if (!days.length) return null;
  return { id: 'ferries', level: 'note', text: 'Ferry on day {days}: check the timetable; book ahead in summer, especially with a vehicle.', vars: { days: dayList(days) }, todo: 'Check the ferry timetables and book.' };
}

// ---- Fuel ----

/** Typical range on a full tank when the traveller hasn't said (they can change it). */
export const DEFAULT_RANGE: Record<string, number> = { motorcycle: 250, motorcycle_2up: 230, car: 600, suv: 550, '4x4': 500, campervan: 550, truck: 800 };

export interface FuelGap { km: number; fromKm: number; toKm: number }

/** Pure part (tested): the longest stretch of the route without a fuel station within `nearKm` of it. Stations far
 *  from the line (other roads) don't count. The start and the end of the route count as filling up. */
export function longestFuelGap(points: LatLng[], stations: LatLng[], nearKm = 3): { gap: FuelGap; totalKm: number } {
  const along: number[] = [0];
  for (let i = 1; i < points.length; i++) along.push(along[i - 1] + distKm(points[i - 1], points[i]));
  const totalKm = along[along.length - 1] || 0;
  const at: number[] = [];
  for (const s of stations) {
    let best = Infinity, k = -1;
    for (let i = 0; i < points.length; i++) {
      if (Math.abs(points[i][0] - s[0]) * 111 > Math.min(best, nearKm)) continue;
      const d = distKm(points[i], s);
      if (d < best) { best = d; k = i; }
    }
    if (k >= 0 && best <= nearKm) at.push(along[k]);
  }
  const stops = [0, ...at.sort((a, b) => a - b), totalKm];
  let gap: FuelGap = { km: 0, fromKm: 0, toKm: 0 };
  for (let i = 1; i < stops.length; i++) if (stops[i] - stops[i - 1] > gap.km) gap = { km: stops[i] - stops[i - 1], fromKm: stops[i - 1], toKm: stops[i] };
  return { gap: { km: Math.round(gap.km), fromKm: Math.round(gap.fromKm), toKm: Math.round(gap.toKm) }, totalKm };
}

/** The Overpass queries for fuel stations within 3 km of the route, in pieces of about 600 km. */
export function fuelQueries(paths: LatLng[][]): string[] {
  const pts = sample(paths, 5);
  const out: string[] = [];
  for (let i = 0; i < pts.length; i += 120) {
    const line = pts.slice(Math.max(0, i - 1), i + 120).map(p => `${p[0].toFixed(4)},${p[1].toFixed(4)}`).join(',');
    out.push(`[out:json][timeout:25];(node["amenity"="fuel"](around:3000,${line});way["amenity"="fuel"](around:3000,${line}););out center 2000;`);
  }
  return out;
}

export function fuelItem(gap: FuelGap | null, rangeKm: number, dayOfKm: (km: number) => number): BriefItem | null {
  if (!gap) return null;
  const vars = { gap: gap.km, range: rangeKm, day: dayOfKm(gap.fromKm + 1) };
  if (gap.km > rangeKm * 0.9) return { id: 'fuel', level: 'serious', text: 'About {gap} without a fuel station near the route (day {day}), more than your range of about {range}.', vars, todo: 'Carry extra fuel (jerrycans) for the stretch on day {day}, or find fuel off the route.', todoVars: vars };
  if (gap.km > rangeKm * 0.7) return { id: 'fuel', level: 'prepare', text: 'About {gap} without a fuel station near the route (day {day}): fill up before it; range about {range}.', vars, todo: 'Fill up before the long stretch on day {day}.', todoVars: vars };
  return { id: 'fuel', level: 'ok', text: 'Fuel: longest stretch without a station about {gap}, within your range of about {range}.', vars };
}

/** Puts it together: the most serious level wins the verdict. */
export function briefing(items: (BriefItem | null)[]): Briefing {
  const list = items.filter((i): i is BriefItem => !!i).sort((a, b) => RANK[b.level] - RANK[a.level]);
  return { verdict: list.reduce<Level>((v, i) => (i.id === 'journeys' ? v : worse(v, i.level)), 'ok'), items: list };
}

// ---- Mappa Mundi journeys along the route ----

/** Distance (km) from a point to a segment, on a local flat projection (fine at these scales). */
export function segmentKm(p: LatLng, a: LatLng, b: LatLng): number {
  const k = Math.cos((p[0] * Math.PI) / 180);
  const [px, py, ax, ay, bx, by] = [p[1] * k, p[0], a[1] * k, a[0], b[1] * k, b[0]];
  const dx = bx - ax, dy = by - ay;
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy)) * 111.2;
}

export interface NearJourney { id: string; title: string; kind: string; sharedKm: number }

/** Pure part (tested): journeys whose line runs along the route (within `nearKm`) for a good part of it: at least
 *  100 km (more than a line that only crosses it) and a fifth of the route, or 300 km. Best first, at most `max`. */
export function journeysAlong(points: LatLng[], list: { id: string; title: string; kind: string; bbox: [number, number, number, number]; overview: LatLng[][] }[], nearKm = 30, max = 3): NearJourney[] {
  if (points.length < 2) return [];
  const lats = points.map(p => p[0]), lngs = points.map(p => p[1]);
  const pad = 0.5;
  const box = [Math.min(...lngs) - pad, Math.min(...lats) - pad, Math.max(...lngs) + pad, Math.max(...lats) + pad];
  const step: number[] = points.map((p, i) => (i ? distKm(points[i - 1], p) : 0));
  const total = step.reduce((a, b) => a + b, 0);
  const out: NearJourney[] = [];
  for (const j of list) {
    const [x0, y0, x1, y1] = j.bbox;
    if (x1 < box[0] || x0 > box[2] || y1 < box[1] || y0 > box[3]) continue;
    const segs = j.overview.flatMap(part => part.slice(1).map((b, i) => [part[i], b] as [LatLng, LatLng]));
    if (!segs.length) continue;
    let shared = 0;
    for (let i = 1; i < points.length; i++) {
      const p = points[i];
      if (segs.some(([a, b]) => segmentKm(p, a, b) <= nearKm)) shared += step[i];
    }
    if (shared >= 300 || (shared >= 100 && shared >= total / 5)) out.push({ id: j.id, title: j.title, kind: j.kind, sharedKm: Math.round(shared) });
  }
  return out.sort((a, b) => b.sharedKm - a.sharedKm).slice(0, max);
}

export function journeysItem(near: NearJourney[]): BriefItem | null {
  if (!near.length) return null;
  return { id: 'journeys', level: 'note', text: 'Others have travelled this way: {list}. See them on Mappa Mundi.', vars: { list: near.map(j => j.title.split(':')[0]).join(' · ') } };
}
