// Re-plan on the road (Ride mode): the request the AI planner gets when plans change mid-trip: behind schedule,
// skipping the next stop, a country to avoid (a closed border), or anything else in the traveller's words. Always from
// where they are now to where the trip ends, with the stops still ahead.
import type { RouteInfo } from '../types';
import type { ScheduleDay } from './schedule';

export type ReplanKind = 'behind' | 'skip' | 'avoid' | 'other';

/** "by motorcycle", "by bike"… for the request (the planner reads English best; it answers in the app's language). */
export function howWords(travelMode: string, vehicle = ''): string {
  if (travelMode === 'BICYCLING') return 'by bike';
  if (travelMode === 'WALKING') return 'on foot';
  if (travelMode === 'TRANSIT') return 'by public transport';
  return vehicle.startsWith('motorcycle') ? 'by motorcycle' : vehicle === 'campervan' ? 'by campervan' : vehicle === '4x4' ? 'by 4x4' : 'by car';
}

/** The stops still ahead when riding day `dayIndex` (that day's own end first), and the days left including today. */
export function ahead(routeInfo: Pick<RouteInfo, 'waypoints'>, schedule: ScheduleDay[], dayIndex: number) {
  const stops = routeInfo.waypoints.slice(dayIndex).map(w => w.location).filter(Boolean);
  const today = schedule.findIndex(d => d.kind === 'ride' && d.legIndex === dayIndex);
  const daysLeft = today >= 0 ? schedule.length - today : Math.max(1, routeInfo.waypoints.length + 1 - dayIndex);
  return { stops, daysLeft };
}

/** What they ride or drive: the vehicle, else read from the kind of riding (touring/adventure/enduro = motorbike). */
export function vehicleOf(r: Pick<RouteInfo, 'vehicle' | 'style'>): string {
  return r.vehicle || (['touring', 'adventure', 'enduro'].includes(r.style?.ride || '') ? 'motorcycle' : '');
}

/** The trip's place nearest to a position (start, each day's end), for when the town there can't be looked up. */
export function nearestPlace(at: { lat: number; lng: number }, places: { name: string; at?: { lat: number; lng: number } }[]): string | null {
  let best: string | null = null, d = Infinity;
  for (const p of places) {
    if (!p.at) continue;
    const k = Math.hypot(p.at.lat - at.lat, (p.at.lng - at.lng) * Math.cos((at.lat * Math.PI) / 180));
    if (k < d) { d = k; best = p.name; }
  }
  return best ? town(best) : null;
}

export interface ReplanInput {
  kind: ReplanKind;
  here: string;
  destination: string;
  travelMode: string;
  vehicle?: string;
  stops: string[];
  days: number;
  /** 'avoid': the country to keep out of; 'other': the traveller's own words. */
  country?: string;
  text?: string;
}

// Nights in open country are named "Near Serpa" / "Perto de Serpa": the planner wants the place itself.
const town = (p: string) => p.split(',')[0].trim().replace(/^(Near|Perto de|Cerca de)\s+/i, '');
const list = (xs: string[]) => xs.map(town).join(', ');

/** Pure (tested): the planner request. */
export function replanRequest(r: ReplanInput): string {
  const how = howWords(r.travelMode, r.vehicle);
  const days = r.days > 0 ? `${r.days} day${r.days === 1 ? '' : 's'}` : '';
  const onRoad = `I'm on the road now, near ${r.here}. Re-plan the rest of my trip:`;
  const through = (xs: string[], fit: boolean) => (xs.length ? `, through ${list(xs)}${fit ? ' if they still fit (drop the ones that don\'t)' : ''}` : '');
  switch (r.kind) {
    case 'behind':
      return `${onRoad} I'm behind schedule. From ${r.here} to ${r.destination} ${how}${days ? ` in ${days}` : ''}${through(r.stops, true)}.`;
    case 'skip': {
      const [next, ...rest] = r.stops;
      return `${onRoad} from ${r.here} to ${r.destination} ${how}, skipping ${next ? town(next) : 'the next stop'}${through(rest, false)}${days ? `, ${days}` : ''}.`;
    }
    case 'avoid':
      return `${onRoad} I can't go through ${r.country} (closed border or unsafe). From ${r.here} to ${r.destination} ${how}, avoiding ${r.country} completely: route round it with places in other countries${days ? `, about ${days}` : ''}. Keep these stops if they're outside ${r.country}: ${list(r.stops) || 'none'}.`;
    case 'other':
    default:
      return `${onRoad} from ${r.here} to ${r.destination} ${how}${days ? ` (${days} left)` : ''}${r.stops.length ? `; stops still ahead: ${list(r.stops)}` : ''}. ${String(r.text || '').trim().slice(0, 500)}`;
  }
}

/** Pure (tested): the stops not yet reached, by how far along the whole route each lies compared with the
 *  traveller's position (nearest point of the route). Stops without a position are kept. */
export function stopsAheadOf(paths: { lat: number; lng: number }[][], stops: { name: string; at?: { lat: number; lng: number } }[], at: { lat: number; lng: number }): string[] {
  const line = paths.flat();
  if (line.length < 2) return stops.map(s => s.name);
  const k = Math.cos((at.lat * Math.PI) / 180);
  const near = (p: { lat: number; lng: number }) => {
    let best = 0, d = Infinity;
    for (let i = 0; i < line.length; i += 3) {
      const e = (line[i].lat - p.lat) ** 2 + ((line[i].lng - p.lng) * k) ** 2;
      if (e < d) { d = e; best = i; }
    }
    return best;
  };
  const me = near(at);
  return stops.filter(s => !s.at || near(s.at) > me).map(s => s.name);
}
