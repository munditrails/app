// The map imagery shared by the trip map and the Inspiration map: OpenTopoMap with a faded, printed-sheet look.
import type { StyleSpecification } from 'maplibre-gl';

export const OSM_CREDIT = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
export const TOPO_PAINT = { 'raster-saturation': -0.38, 'raster-contrast': -0.08, 'raster-brightness-min': 0.05, 'raster-hue-rotate': -4 };

export const raster = (tiles: string[], attribution: string, maxzoom: number, paint: Record<string, number>): StyleSpecification => ({
  version: 8,
  sources: { base: { type: 'raster', tiles, tileSize: 256, attribution, maxzoom } },
  layers: [{ id: 'base', type: 'raster', source: 'base', paint }],
});

export const TOPO_STYLE = raster(['https://tile.opentopomap.org/{z}/{x}/{y}.png'],
  `${OSM_CREDIT}, SRTM | Style © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)`, 17, TOPO_PAINT);

/** The Inspiration globe: NASA Blue Marble satellite imagery when zoomed out (public domain, free for any use),
 *  fading into the topographic map as you zoom in to a journey. */
export const BLUE_MARBLE = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/2004-08/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg';
export const GLOBE_STYLE: StyleSpecification = {
  version: 8,
  // Fonts for labels drawn on the map (the safety pins' numbers).
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    sat: { type: 'raster', tiles: [BLUE_MARBLE], tileSize: 256, maxzoom: 8, attribution: 'Imagery: <a href="https://earthdata.nasa.gov/gibs">NASA Blue Marble (GIBS)</a>' },
    base: { type: 'raster', tiles: ['https://tile.opentopomap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 17,
      attribution: `${OSM_CREDIT}, SRTM | Style © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)` },
  },
  layers: [
    { id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 4.5, 1, 6.5, 0], 'raster-saturation': -0.1 } },
    { id: 'base', type: 'raster', source: 'base', minzoom: 4, paint: { ...TOPO_PAINT, 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 4.5, 0, 6.5, 1] } },
  ],
};

/** Close-up satellite for the Inspiration map: MapTiler's when a key is set (sharp to street level; check your
 *  MapTiler plan allows commercial use), else EOX's Sentinel-2 cloudless 2016 (CC BY 4.0, ~10 m). */
export function closeSatellite(maptilerKey?: string) {
  return maptilerKey
    ? { type: 'raster' as const, tiles: [`https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=${maptilerKey}`], tileSize: 512, maxzoom: 20,
        attribution: '<a href="https://www.maptiler.com/copyright/">© MapTiler</a>' }
    : { type: 'raster' as const, tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'], tileSize: 256, maxzoom: 15,
        attribution: '<a href="https://s2maps.eu">Sentinel-2 cloudless 2016</a> by EOX (contains modified Copernicus Sentinel data)' };
}

// ---- The clean topographic map (vector): OpenFreeMap's "liberty" with hill shading, one name per place ----
// The raster OpenTopoMap prints two names for many places ("NEDERLAND (NETHERLANDS)"); here each label is the name
// in the app's language, else the local one in Latin letters, else the local one.
const LIBERTY_URL = 'https://tiles.openfreemap.org/styles/liberty';
let liberty: Promise<StyleSpecification> | null = null;
export function libertyStyle(): Promise<StyleSpecification> {
  liberty ??= fetch(LIBERTY_URL, { signal: AbortSignal.timeout(15000) })
    .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
    .catch(err => { liberty = null; throw err; });
  return liberty;
}

/** One name per label, in `language` (an app language such as 'en' or 'pt-PT'). */
export function singleNames<L extends { type: string; layout?: Record<string, unknown> }>(layers: L[], language: string): L[] {
  const lang = language.split('-')[0];
  const name = ['coalesce', ['get', `name:${lang}`], ...(lang === 'en' ? [['get', 'name_en']] : []), ['get', 'name:latin'], ['get', 'name']];
  return layers.map(l => {
    const field = l.layout?.['text-field'];
    if (l.type !== 'symbol' || !field || !JSON.stringify(field).includes('name')) return l;
    return { ...l, layout: { ...l.layout, 'text-field': name } };
  });
}

/** Elevation tiles (Mapzen terrarium, AWS Open Data): hill shading and the 3D terrain. */
export const DEM_SOURCE = {
  type: 'raster-dem' as const, encoding: 'terrarium' as const, tileSize: 256, maxzoom: 15,
  tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
  attribution: 'Terrain: Mapzen, AWS Open Data',
};
export const HILLSHADE_LAYER = {
  id: 'hillshade', type: 'hillshade' as const, source: 'hillshade-dem',
  paint: { 'hillshade-exaggeration': 0.45, 'hillshade-shadow-color': '#5b4a33', 'hillshade-highlight-color': '#fffaf0', 'hillshade-accent-color': '#7a6a50' },
};

/** The clean topo: the vector map, hill shading under the water and roads, labels in one language. */
export async function cleanTopoStyle(language: string): Promise<StyleSpecification> {
  const s = await libertyStyle();
  const layers = singleNames(s.layers as any[], language);
  const at = Math.max(0, layers.findIndex(l => l.id === 'water'));
  return {
    ...s,
    sources: { ...s.sources, 'hillshade-dem': DEM_SOURCE },
    layers: [...layers.slice(0, at), HILLSHADE_LAYER, ...layers.slice(at)],
  } as StyleSpecification;
}
