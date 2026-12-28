// "Can I do this trip?": the first thing under a planned route. One verdict and a few lines (weather on those dates,
// safety advice, borders and visas, altitude, long days, ferries, fuel for cars and motorbikes, journeys others made
// this way), then what to sort out before leaving. Each line points to the section with the details.
import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, ClipboardCheck, Compass, Fuel, Info, Loader2, OctagonAlert } from 'lucide-react';
import type { RouteInfo } from '../types';
import type { ScheduleDay } from '../lib/schedule';
import type { TripWeather } from '../lib/useTripWeather';
import { useSettings } from '../lib/settings';
import { weatherFacts } from '../lib/weather';
import { routeSafety, RouteSafety as SafetyResult, sample } from '../lib/routeSafety';
import { useSafetyData } from './SafetyLayer';
import { useBorders, checkText } from './BordersCard';
import { regionName } from './PassportSelect';
import { loadJourneys } from '../lib/inspiration';
import { overpass } from '../lib/overpass';
import {
  altitudeItem, bordersItem, briefing, BriefItem, daysItem, DEFAULT_RANGE, ferriesItem, FuelGap, fuelItem, fuelQueries,
  journeysAlong, journeysItem, Level, longestFuelGap, NearJourney, safetyItem, weatherItem,
} from '../lib/briefing';
import { cn } from '../lib/utils';
import { setTripBriefing } from '../lib/tripBriefingStore';

const fill = (s: string, v?: Record<string, string | number>) => { let out = s; for (const [k, val] of Object.entries(v || {})) out = out.split(`{${k}}`).join(String(val)); return out; };

type LatLng = { lat: number; lng: number };

const LOOK: Record<Level, { icon: React.ElementType; color: string; bg: string }> = {
  ok: { icon: CheckCircle2, color: 'text-emerald-700', bg: 'bg-emerald-50 border-emerald-200' },
  note: { icon: Info, color: 'text-sky-700', bg: 'bg-sky-50 border-sky-200' },
  prepare: { icon: AlertTriangle, color: 'text-amber-700', bg: 'bg-amber-50 border-amber-200' },
  serious: { icon: OctagonAlert, color: 'text-red-700', bg: 'bg-red-50 border-red-200' },
};
const VERDICT: Record<Level, string> = {
  ok: 'Looks good to go',
  note: 'Looks good, a few things to know',
  prepare: 'Doable, with some preparation',
  serious: 'Serious concerns: read before you go',
};
const LABEL: Record<BriefItem['id'], string> = {
  weather: 'Weather', safety: 'Safety', borders: 'Borders', altitude: 'Altitude', days: 'Pace', ferries: 'Ferries', fuel: 'Fuel', journeys: 'Mappa Mundi',
};

/** What the briefing knows, for the AI advisor (plain English, one line each). */
export function briefingForAi(items: BriefItem[], t: (s: string, v?: Record<string, string | number>) => string) {
  return items.map(i => `${LABEL[i.id]}: ${t(i.text, i.vars)}`).join('\n');
}

const TripBriefing: React.FC<{
  routeInfo: RouteInfo;
  paths: LatLng[][];
  schedule: ScheduleDay[];
  weather: TripWeather;
}> = ({ routeInfo, paths, schedule, weather }) => {
  const { t, settings, dist, elev } = useSettings();
  const [open, setOpen] = useState(true);
  const legs = routeInfo.legs || [];
  const driving = routeInfo.travelMode === 'DRIVING';
  const pts = useMemo(() => paths.map(p => p.map(x => [x.lat, x.lng] as [number, number])), [paths]);
  const key = useMemo(() => paths.map(p => `${p.length}:${p[0]?.lat},${p[0]?.lng}:${p[p.length - 1]?.lat}`).join('|'), [paths]);

  // Safety (same data as the safety section).
  const { data: safetyData } = useSafetyData(true);
  const [safety, setSafety] = useState<SafetyResult | null>(null);
  useEffect(() => {
    if (!safetyData || !pts.some(p => p.length > 1)) return;
    let live = true;
    routeSafety(pts, safetyData).then(r => { if (live) setSafety(r); }).catch(() => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, safetyData]);

  const { borders, passport } = useBorders(paths, driving);

  // Journeys on Mappa Mundi along this route.
  const [near, setNear] = useState<NearJourney[]>([]);
  useEffect(() => {
    let live = true;
    loadJourneys().then(list => { if (live) setNear(journeysAlong(sample(pts, 10), list.filter(j => !j.crossing))); }).catch(() => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Fuel: checked on request (it asks OpenStreetMap for the stations along the whole route).
  const [range, setRange] = useState<number>(routeInfo.style?.vehicleInfo?.rangeKm || DEFAULT_RANGE[routeInfo.vehicle || 'car'] || 400);
  const [gap, setGap] = useState<FuelGap | null>(null);
  const [fuelState, setFuelState] = useState<'idle' | 'busy' | 'failed'>('idle');
  useEffect(() => { setGap(null); setFuelState('idle'); }, [key]);
  const checkFuel = async () => {
    setFuelState('busy');
    try {
      const found: [number, number][] = [];
      for (const q of fuelQueries(pts)) {
        const els = await overpass(q, 40000);
        for (const e of els) { const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon; if (lat != null && lon != null) found.push([lat, lon]); }
      }
      setGap(longestFuelGap(sample(pts, 2), found).gap);
      setFuelState('idle');
    } catch { setFuelState('failed'); }
  };
  // The trip day a km along the route falls on (rest days counted).
  const dayOfKm = (km: number) => {
    let sum = 0;
    for (let i = 0; i < legs.length; i++) {
      sum += (legs[i].distanceMeters || 0) / 1000;
      if (km <= sum) { const d = schedule.findIndex(s => s.kind === 'ride' && s.legIndex === i); return d >= 0 ? d + 1 : i + 1; }
    }
    return schedule.length || legs.length;
  };

  const facts = useMemo(() => weatherFacts(weather.days), [weather.days]);
  const names = (codes: string) => codes.split(', ').map(c => (/^[A-Z]{2}$/.test(c) ? regionName(c, settings.language) : c)).join(', ');
  const result = useMemo(() => {
    const b = bordersItem(borders, passport);
    if (b?.vars?.list) b.vars = { ...b.vars, list: names(String(b.vars.list)) };
    if (b?.todoVars?.list) b.todoVars = { ...b.todoVars, list: names(String(b.todoVars.list)) };
    const w = weatherItem(facts, schedule.length, weather.assumedStart);
    const deg = (c: number) => (settings.units === 'imperial' ? `${Math.round(c * 9 / 5 + 32)}°F` : `${Math.round(c)}°C`);
    if (w?.vars) w.vars = { ...w.vars, min: deg(Number(w.vars.min)), max: deg(Number(w.vars.max)), ...(w.vars.notes ? { notes: String(w.vars.notes).split('|').map(n => t(n)).join(', ') } : {}) };
    const a = altitudeItem(legs);
    if (a?.vars) a.vars = { ...a.vars, m: elev(Number(a.vars.m)) };
    const f = driving ? fuelItem(gap, range, dayOfKm) : null;
    const km = (n: unknown) => dist(Number(n), 0);
    if (f?.vars) f.vars = { ...f.vars, gap: km(f.vars.gap), range: km(f.vars.range) };
    if (f?.todoVars) f.todoVars = { ...f.todoVars, gap: km(f.todoVars.gap), range: km(f.todoVars.range) };
    return briefing([
      w,
      safetyItem(safety),
      b,
      a,
      daysItem(legs, routeInfo.travelMode, routeInfo.vehicle),
      ferriesItem(legs),
      f,
      journeysItem(near),
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facts, safety, borders, passport, legs, gap, range, near, settings.language, settings.units, weather.assumedStart]);

  // Kept for the AI advisor, which sends it with the trip so its advice matches what the card says.
  useEffect(() => { setTripBriefing(briefingForAi(result.items, (s, v) => fill(s, v))); return () => setTripBriefing(''); }, [result]);

  const todo = [
    ...result.items.filter(i => i.todo && i.id !== 'borders').map(i => t(i.todo!, i.todoVars)),
    ...(borders?.checklist || []).map(c => checkText(c, t, codes => codes.map(x => regionName(x, settings.language)).join(', '))),
  ];
  const look = LOOK[result.verdict];
  const Verdict = look.icon;
  const loading = !safety || !borders || weather.loading;

  return (
    <section className={cn('rounded-lg border', look.bg)}>
      <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="flex w-full items-start gap-2 p-2.5 text-left">
        {open ? <ChevronDown size={14} className="mt-1 shrink-0 text-slate-600" /> : <ChevronRight size={14} className="mt-1 shrink-0 text-slate-600" />}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600"><ClipboardCheck size={13} />{t('Can I do this trip?')}</span>
          <span className={cn('flex items-center gap-1.5 text-sm font-bold', look.color)}>
            <Verdict size={15} className="shrink-0" />{t(VERDICT[result.verdict])}
            {loading && <Loader2 size={12} className="animate-spin text-slate-400" aria-label={t('Checking the route…')} />}
          </span>
        </span>
      </button>
      {open && (
        <div className="space-y-2 px-2.5 pb-2.5">
          <ul className="space-y-1.5">
            {result.items.map(item => {
              const L = LOOK[item.level];
              const Icon = item.id === 'journeys' ? Compass : L.icon;
              return (
                <li key={item.id} className="flex items-start gap-2 rounded-md bg-white/80 p-2 text-[12.5px] leading-snug text-slate-800">
                  <Icon size={14} className={cn('mt-0.5 shrink-0', L.color)} />
                  <span className="min-w-0">
                    <span className="mr-1 font-bold text-slate-900">{t(LABEL[item.id])}</span>
                    {t(item.text, item.vars)}
                    {item.id === 'journeys' && (
                      <span className="mt-1 flex flex-wrap gap-1">
                        {near.map(j => (
                          <button key={j.id} onClick={() => window.dispatchEvent(new CustomEvent('mt-open-journey', { detail: j.id }))}
                            className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-100">
                            {j.title.split(':')[0]} · {dist(j.sharedKm, 0)}
                          </button>
                        ))}
                      </span>
                    )}
                    {item.id === 'fuel' && <FuelRange range={range} onRange={setRange} onCheck={checkFuel} busy={fuelState === 'busy'} again />}
                  </span>
                </li>
              );
            })}
            {driving && !gap && (
              <li className="flex items-start gap-2 rounded-md bg-white/80 p-2 text-[12.5px] leading-snug text-slate-800">
                <Fuel size={14} className="mt-0.5 shrink-0 text-slate-500" />
                <span className="min-w-0">
                  <span className="mr-1 font-bold text-slate-900">{t('Fuel')}</span>
                  {fuelState === 'failed' ? t('Couldn’t check the fuel stations just now. Try again in a minute.') : t('Check for long stretches without fuel stations.')}
                  <FuelRange range={range} onRange={setRange} onCheck={checkFuel} busy={fuelState === 'busy'} />
                </span>
              </li>
            )}
          </ul>
          {todo.length > 0 && (
            <div className="rounded-md border border-slate-200 bg-white p-2">
              <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-600">{t('Sort out before you leave')}</p>
              <ul className="space-y-1 text-[12px] text-slate-800">
                {todo.map((x, i) => (
                  <li key={i} className="flex items-start gap-1.5"><input type="checkbox" className="mt-0.5 accent-emerald-600" aria-label={x} /><span>{x}</span></li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-[10px] leading-snug text-slate-500">{t('A quick check from open data, not a guarantee: see the sections below for details and sources.')}</p>
        </div>
      )}
    </section>
  );
};

const FuelRange: React.FC<{ range: number; onRange: (n: number) => void; onCheck: () => void; busy: boolean; again?: boolean }> = ({ range, onRange, onCheck, busy, again }) => {
  const { t, settings } = useSettings();
  const imperial = settings.units === 'imperial';
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
      <label className="flex items-center gap-1">
        {t('Range on a full tank')}
        <input type="number" min={50} max={3000} step={10} value={Math.round(imperial ? range / 1.609 : range)}
          onChange={(e) => { const v = Number(e.target.value); if (v > 0) onRange(Math.round(imperial ? v * 1.609 : v)); }}
          className="h-6 w-16 rounded-sm border border-slate-300 bg-white px-1 text-[11px]" />
        {imperial ? 'mi' : 'km'}
      </label>
      <button onClick={onCheck} disabled={busy} className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-0.5 font-semibold text-white disabled:opacity-60">
        {busy ? <Loader2 size={11} className="animate-spin" /> : <Fuel size={11} />}{again ? t('Check again') : t('Check fuel stops')}
      </button>
    </span>
  );
};

export default TripBriefing;
