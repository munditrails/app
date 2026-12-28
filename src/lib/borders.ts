// Borders and papers along a planned route: the countries it enters (in order, with where it crosses), what the
// traveller's passport needs there (Passport Index Data, MIT licence), and for trips with their own vehicle what UK
// travel advice says about driving papers. Data files are in public/borders (built by scripts/borders/build.mjs).
// Everything here is a pointer to check, not a ruling: rules change and depend on the person, so each country links
// to the official advice.
import { codeAt, distKm, loadShapes, sample } from './routeSafety';

type LatLng = [number, number];

export type VisaKind = 'free' | 'arrival' | 'eta' | 'evisa' | 'visa' | 'no';
export interface VisaRule { kind: VisaKind; days?: number }
export interface VisaFile { passport: string; updated: string; to: Record<string, string> }
export interface DrivingInfo {
  name: string; url: string;
  /** International driving permit versions UK advice names ("1949", "1968" or "1949+1968"). */
  idp: string | null;
  greenCard: string; carnet: string; temporaryImport: string;
  /** How long a passport must be valid (from the entry requirements). */
  passport: string;
  ukLicence: string;
  updated: string;
}
export interface DrivingFile { updated: string; source: string; countries: Record<string, DrivingInfo> }

const KIND: Record<string, VisaKind> = { f: 'free', a: 'arrival', t: 'eta', e: 'evisa', v: 'visa', x: 'no' };

/** "f90" → visa free for 90 days. */
export function parseRule(code: string | undefined): VisaRule | null {
  if (!code) return null;
  const kind = KIND[code[0]];
  if (!kind) return null;
  const days = Number(code.slice(1));
  return days > 0 ? { kind, days } : { kind };
}

/** The Schengen area: one 90-days-in-180 allowance for all of it, for visitors. */
export const SCHENGEN = new Set(['AT', 'BE', 'BG', 'CH', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IS', 'IT', 'LI', 'LT', 'LU', 'LV', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK']);
/** EU and EEA citizens move freely in these (plus Switzerland). */
export const EU_EEA = new Set(['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK', 'IS', 'LI', 'NO', 'CH']);
/** Countries in the Green Card insurance system (Council of Bureaux members, cobx.org), where a motor policy's cover
 *  is shown with a Green Card; inside the EU/EEA and Switzerland the policy itself is enough. Russia and Belarus were
 *  suspended in 2023: insurance is bought at their borders. Insurers decide what each policy covers, so the app
 *  says "ask your insurer". */
export const GREEN_CARD = new Set([...EU_EEA, 'AD', 'AL', 'AZ', 'BA', 'GB', 'IL', 'IR', 'MA', 'MD', 'ME', 'MK', 'RS', 'TN', 'TR', 'UA']);

export interface CountryOnRoute {
  code: string;
  /** Where the route first enters it (the start, for the first country). */
  at: LatLng;
  /** Km along the route at that point. */
  km: number;
}

/** Pure part (tested): the countries the points pass through, in order, each listed once, from a way to tell the
 *  country at a point. Short dips (fewer than `minPoints` points in a row, e.g. a road that clips a corner of a
 *  neighbour) still count: a border is a border. */
export function countriesAlongFrom(points: LatLng[], code: (p: LatLng) => string | null): CountryOnRoute[] {
  const out: CountryOnRoute[] = [];
  const seen = new Set<string>();
  let km = 0;
  for (let i = 0; i < points.length; i++) {
    if (i) km += distKm(points[i - 1], points[i]);
    const c = code(points[i]);
    if (!c || seen.has(c)) continue;
    seen.add(c);
    out.push({ code: c, at: points[i], km: Math.round(km) });
  }
  return out;
}

// The briefing and the borders section ask for the same route: work it out once.
let last: { key: string; result: Promise<CountryOnRoute[]> } | null = null;
export function countriesAlong(paths: LatLng[][]): Promise<CountryOnRoute[]> {
  const key = paths.map(p => `${p.length}:${p[0]}:${p[p.length - 1]}`).join('|');
  if (last?.key !== key) last = { key, result: loadShapes().then(list => countriesAlongFrom(sample(paths, 3), p => codeAt(list, p))) };
  return last.result;
}

const cache = new Map<string, Promise<unknown>>();
function getJson<T>(url: string): Promise<T | null> {
  if (!cache.has(url)) cache.set(url, fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => { cache.delete(url); return null; }));
  return cache.get(url) as Promise<T | null>;
}
export const loadVisas = (passport: string) => (/^[A-Z]{2}$/.test(passport) ? getJson<VisaFile>(`/borders/visa/${passport}.json`) : Promise.resolve(null));
export const loadDriving = () => getJson<DrivingFile>('/borders/driving.json');

export interface BorderRow {
  code: string;
  at: LatLng;
  km: number;
  /** The traveller's own country (no visa question). */
  home: boolean;
  /** Free movement (EU/EEA citizen in the EU/EEA). */
  freeMovement: boolean;
  visa: VisaRule | null;
  driving?: DrivingInfo;
  /** Needs action before leaving: a visa, an e-visa or a travel authorisation to apply for. */
  apply: boolean;
}

export type CheckItem =
  | { id: 'visa'; countries: string[] }
  | { id: 'evisa'; countries: string[] }
  | { id: 'eta'; countries: string[] }
  | { id: 'arrival'; countries: string[] }
  | { id: 'no-entry'; countries: string[] }
  | { id: 'schengen'; days: number; countries: string[] }
  | { id: 'passport-validity'; countries: string[] }
  | { id: 'idp'; versions: string[]; countries: string[] }
  | { id: 'green-card'; countries: string[] }
  | { id: 'insurance-local'; countries: string[] }
  | { id: 'carnet'; countries: string[] }
  | { id: 'vehicle-docs' };

export interface Borders { rows: BorderRow[]; checklist: CheckItem[]; crossings: number }

/** Pure part (tested): the rows and the before-you-go list. `vehicle`: they take their own car or motorbike. */
export function bordersFor(countries: CountryOnRoute[], passport: string | null, visas: VisaFile | null, driving: DrivingFile | null, vehicle: boolean): Borders {
  const eu = !!passport && EU_EEA.has(passport);
  const rows: BorderRow[] = countries.map(c => {
    const home = c.code === passport;
    const freeMovement = !home && eu && EU_EEA.has(c.code);
    const visa = home || !passport ? null : parseRule(visas?.to[c.code]);
    return {
      ...c, home, freeMovement, visa,
      driving: driving?.countries[c.code],
      apply: !!visa && (visa.kind === 'visa' || visa.kind === 'evisa' || visa.kind === 'eta'),
    };
  });
  const abroad = rows.filter(r => !r.home);
  const by = (k: VisaKind) => abroad.filter(r => r.visa?.kind === k && !r.freeMovement).map(r => r.code);
  const checklist: CheckItem[] = [];
  const push = (item: CheckItem) => { if (!('countries' in item) || item.countries.length) checklist.push(item); };
  push({ id: 'no-entry', countries: by('no') });
  push({ id: 'visa', countries: by('visa') });
  push({ id: 'evisa', countries: by('evisa') });
  push({ id: 'eta', countries: by('eta') });
  push({ id: 'arrival', countries: by('arrival') });
  // Visitors (not EU/EEA citizens) share one 90-in-180-days allowance across the whole Schengen area.
  const schengen = abroad.filter(r => SCHENGEN.has(r.code) && !r.freeMovement && r.visa?.kind === 'free');
  if (passport && !eu && schengen.length) push({ id: 'schengen', days: Math.min(...schengen.map(r => r.visa!.days || 90)), countries: schengen.map(r => r.code) });
  push({ id: 'passport-validity', countries: abroad.filter(r => !r.freeMovement && /at least (?:3|6) months|150 days|blank page/i.test(r.driving?.passport || '')).map(r => r.code) });
  if (vehicle && abroad.length) {
    const idp = abroad.filter(r => r.driving?.idp);
    push({ id: 'idp', versions: [...new Set(idp.flatMap(r => r.driving!.idp!.split('+')))].sort(), countries: idp.map(r => r.code) });
    // A Green Card for member countries outside the EU/EEA and Switzerland (no card needed there).
    push({ id: 'green-card', countries: abroad.filter(r => GREEN_CARD.has(r.code) && !EU_EEA.has(r.code)).map(r => r.code) });
    // Outside the Green Card system: buy local third-party insurance at or before the border.
    push({ id: 'insurance-local', countries: abroad.filter(r => !GREEN_CARD.has(r.code)).map(r => r.code) });
    push({ id: 'carnet', countries: abroad.filter(r => r.driving?.carnet || r.driving?.temporaryImport).map(r => r.code) });
    push({ id: 'vehicle-docs' });
  }
  return { rows, checklist, crossings: Math.max(0, rows.length - 1) };
}

/** The country's name in the app's language. */
export function countryName(code: string, language: string): string {
  try {
    const names = new Intl.DisplayNames([language === 'en' ? 'en-GB' : language], { type: 'region' });
    return names.of(code) || code;
  } catch { return code; }
}

/** Flag emoji from a two-letter code. */
export const flag = (code: string) => (/^[A-Z]{2}$/.test(code) ? String.fromCodePoint(...[...code].map(c => 0x1f1e6 + c.charCodeAt(0) - 65)) : '');
