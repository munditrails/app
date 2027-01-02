// Place memory: names the map services got wrong and the planner then found correctly ("Coqueiros" near Florianópolis
// is a district there, not the town of the same name 500 km away). Each correction is remembered on this device at once
// and, for signed-in users, shared in Firestore (collection "places": anyone reads, signed-in users add, nobody can move
// an entry someone else made; see firestore.rules), so the next traveller gets the right place straight away.
import type { LatLng } from './geo';
import { haversineKm } from './geo';

export interface RememberedPlace {
  /** The name as looked up, folded: "coqueiros". */
  name: string;
  /** A name that finds it again: "Coqueiros, Florianópolis, Brazil". */
  label: string;
  lat: number;
  lng: number;
  /** How many times it was confirmed (by different trips or people). */
  n: number;
}

const LOCAL_KEY = 'munditrails.places';
const LOCAL_MAX = 300;

/** "Praia Mole, Florianópolis, Brazil" → "praia mole" (first part, lower case, no accents). */
export function foldName(place: string): string {
  return place.split(',')[0].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** The remembered place of that name nearest to `near`, within `maxKm` (the most confirmed one when two are close). */
export function pickRemembered(entries: RememberedPlace[], place: string, near: LatLng, maxKm: number): RememberedPlace | null {
  const name = foldName(place);
  return entries
    .filter(e => e.name === name)
    .map(e => ({ e, km: haversineKm(near, { lat: e.lat, lng: e.lng }) }))
    .filter(x => x.km <= maxKm)
    .sort((a, b) => (b.e.n - a.e.n) || (a.km - b.km))[0]?.e || null;
}

/** Firestore document id: the name and a 1° cell, so one name can be remembered in several regions. */
export const placeId = (p: { name: string; lat: number; lng: number }) =>
  `${p.name.replace(/[^a-z0-9 -]/g, '').replace(/ /g, '-').slice(0, 60)}@${Math.round(p.lat)},${Math.round(p.lng)}`;

function readLocal(): RememberedPlace[] {
  try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]'); } catch { return []; }
}
function writeLocal(list: RememberedPlace[]) {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(list.slice(-LOCAL_MAX))); } catch { /* storage full or blocked */ }
}

const shared = new Map<string, Promise<RememberedPlace[]>>();
const timeout = <T,>(p: Promise<T>, ms: number, fallback: T) => Promise.race([p, new Promise<T>(r => setTimeout(() => r(fallback), ms))]);

/** Shared entries with this name (once per session; none if Firestore can't be reached or its rules aren't published). */
function sharedNamed(name: string): Promise<RememberedPlace[]> {
  if (typeof window === 'undefined') return Promise.resolve([]);
  if (!shared.has(name)) {
    shared.set(name, timeout((async () => {
      const [{ db }, { collection, getDocs, query, where, limit }] = await Promise.all([import('../firebase'), import('firebase/firestore')]);
      const snap = await getDocs(query(collection(db, 'places'), where('name', '==', name), limit(20)));
      return snap.docs.map(d => d.data() as RememberedPlace);
    })().catch(() => []), 2500, []));
  }
  return shared.get(name)!;
}

/** A place of this name remembered near `near` (this device first, then shared). */
export async function recallPlace(place: string, near: LatLng, maxKm: number): Promise<{ name: string; at: LatLng } | null> {
  const local = typeof localStorage !== 'undefined' ? pickRemembered(readLocal(), place, near, maxKm) : null;
  const found = local || pickRemembered(await sharedNamed(foldName(place)), place, near, maxKm);
  return found ? { name: found.label, at: { lat: found.lat, lng: found.lng } } : null;
}

/** Remember a correction: the name as the AI wrote it, and where it really is. */
export async function rememberPlace(place: string, label: string, at: LatLng): Promise<void> {
  const name = foldName(place);
  if (name.length < 3) return;
  const entry: RememberedPlace = { name, label: label.slice(0, 150), lat: +at.lat.toFixed(5), lng: +at.lng.toFixed(5), n: 1 };
  if (typeof localStorage !== 'undefined') {
    const list = readLocal();
    const same = list.find(e => e.name === name && haversineKm(e, at) < 5);
    if (same) same.n += 1; else list.push(entry);
    writeLocal(list);
  }
  shared.delete(name);
  if (typeof window === 'undefined') return;
  try {
    const [{ db, auth }, { doc, getDoc, setDoc, updateDoc, increment }] = await Promise.all([import('../firebase'), import('firebase/firestore')]);
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const ref = doc(db, 'places', placeId(entry));
    const existing = await getDoc(ref);
    if (!existing.exists()) await setDoc(ref, { ...entry, by: uid, at: Date.now() });
    // Someone already found it here: one more confirmation (an entry is never moved).
    else if (haversineKm(existing.data() as RememberedPlace, at) < 5) await updateDoc(ref, { n: increment(1), at: Date.now() });
  } catch { /* offline, or the rules aren't published yet: this device still remembers */ }
}
