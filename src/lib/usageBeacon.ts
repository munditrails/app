// Tells the server (its usage monitor, server/usageMonitor.ts) that a map loaded, or that MapTiler refused one: map
// loads are what MapTiler's plan counts, and only the browser sees them. Nothing about the visitor is sent.
import type { Map as MapLibreMap } from 'maplibre-gl';

export function beacon(kind: 'map-route' | 'map-globe' | 'maptiler-refused') {
  try {
    const body = JSON.stringify({ kind });
    if (navigator.sendBeacon?.('/api/beacon', new Blob([body], { type: 'application/json' }))) return;
    void fetch('/api/beacon', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => undefined);
  } catch { /* never in the way */ }
}

/** One "map loaded" per map, and one report if MapTiler answers 403/429 (plan limit or key restriction). */
export function watchMap(map: MapLibreMap, kind: 'map-route' | 'map-globe') {
  map.once('load', () => beacon(kind));
  let told = false;
  map.on('error', (e) => {
    const err = (e as { error?: { status?: number; url?: string } }).error;
    const status = err?.status, url = err?.url || '';
    if (!told && (status === 403 || status === 429) && /maptiler/i.test(url)) { told = true; beacon('maptiler-refused'); }
  });
}
