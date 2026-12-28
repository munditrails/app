// "Change plan" in Ride mode: when the trip changes on the road, the AI planner re-plans the rest from where the
// traveller is: behind schedule, skip the next stop, avoid a country (a closed border), or in their own words.
import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Route as RouteIcon, X } from 'lucide-react';
import type { RouteInfo } from '../types';
import type { ScheduleDay } from '../lib/schedule';
import type { LatLng } from '../lib/geo';
import { useSettings } from '../lib/settings';
import { ahead, nearestPlace, ReplanKind, replanRequest, stopsAheadOf, vehicleOf } from '../lib/replan';
import { countriesAlong } from '../lib/borders';
import { settlementAt } from '../lib/overpass';
import { regionName } from './PassportSelect';
import { cn } from '../lib/utils';

const ReplanPanel: React.FC<{
  routeInfo: RouteInfo;
  vehicle?: string;
  paths: LatLng[][];
  schedule: ScheduleDay[];
  dayIndex: number;
  position?: LatLng;
  onReplan: (request: string) => void;
  onClose: () => void;
}> = ({ routeInfo, vehicle, paths, schedule, dayIndex, position, onReplan, onClose }) => {
  const { t, settings } = useSettings();
  const { stops, daysLeft } = useMemo(() => ahead(routeInfo, schedule, dayIndex), [routeInfo, schedule, dayIndex]);
  const [kind, setKind] = useState<ReplanKind>('behind');
  const [days, setDays] = useState(Math.max(1, daysLeft - 1));
  const [country, setCountry] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  // Countries still ahead (for "avoid a country"), from today's route on.
  const [countries, setCountries] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    countriesAlong(paths.slice(dayIndex).map(p => p.map(x => [x.lat, x.lng] as [number, number])))
      .then(list => { if (live) { const codes = list.map(c => c.code).slice(1); setCountries(codes); setCountry(c => c || codes[0] || ''); } })
      .catch(() => {});
    return () => { live = false; };
  }, [paths, dayIndex]);

  const send = async () => {
    setBusy(true);
    // Where they are: the town near the GPS position, else where today started.
    const start = routeInfo.legs?.[dayIndex]?.from || routeInfo.origin;
    const place = position ? await Promise.race([settlementAt(position).catch(() => null), new Promise<null>(r => setTimeout(() => r(null), 8000))]) : null;
    const known = position ? nearestPlace(position, [
      { name: routeInfo.origin, at: paths[0]?.[0] },
      ...(routeInfo.legs || []).map(l => ({ name: l.to, at: l.end })),
    ]) : null;
    const here = place?.name || known || start;
    onReplan(replanRequest({
      language: settings.language,
      kind, here, destination: routeInfo.destination, travelMode: routeInfo.travelMode, vehicle: vehicle || vehicleOf(routeInfo),
      // Not the place they're at already, nor stops they've passed.
      stops: (position ? stopsAheadOf(paths, routeInfo.waypoints.map((w, i) => ({ name: w.location, at: w.position || routeInfo.legs?.[i]?.end })).filter(w => stops.includes(w.name)), position) : stops)
        .filter(s => s.split(',')[0].replace(/^(Near|Perto de)\s+/i, '') !== here.split(',')[0]),
      days: kind === 'behind' ? days : daysLeft, country: country ? regionName(country, 'en') : undefined, text,
    }));
    setBusy(false);
  };

  const option = (id: ReplanKind, label: string) => (
    <button key={id} onClick={() => setKind(id)} aria-pressed={kind === id}
      className={cn('rounded-md border px-2 py-1.5 text-left text-xs font-semibold', kind === id ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-emerald-200 text-emerald-900 hover:bg-emerald-50')}>
      {label}
    </button>
  );
  const ready = kind === 'behind' ? days > 0 : kind === 'skip' ? stops.length > 0 : kind === 'avoid' ? !!country : text.trim().length > 3;

  return (
    <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-2.5">
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-900"><RouteIcon size={13} />{t('Change plan from here')}</p>
        <button onClick={onClose} aria-label={t('Close')} className="rounded p-0.5 hover:bg-emerald-100"><X size={15} /></button>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {option('behind', t('Behind schedule'))}
        {option('skip', t('Skip the next stop'))}
        {option('avoid', t('Avoid a country'))}
        {option('other', t('Something else'))}
      </div>
      {kind === 'behind' && (
        <label className="flex items-center gap-2 text-xs">
          {t('Days left from today')}
          <input type="number" min={1} max={120} value={days} onChange={(e) => setDays(Math.max(1, Number(e.target.value) || 1))}
            className="h-7 w-16 rounded-sm border border-emerald-200 bg-white px-1.5" />
          <span className="text-[11px] text-slate-500">{t('(planned: {n})', { n: daysLeft })}</span>
        </label>
      )}
      {kind === 'skip' && (
        <p className="text-xs text-slate-700">{stops[0] ? t('Skip {place} and go on to the next stops.', { place: stops[0].split(',')[0] }) : t('There are no more stops before the end.')}</p>
      )}
      {kind === 'avoid' && (
        countries.length ? (
          <select value={country} onChange={(e) => setCountry(e.target.value)} className="h-8 w-full rounded-sm border border-emerald-200 bg-white px-2 text-xs" aria-label={t('Avoid a country')}>
            {countries.map(c => <option key={c} value={c}>{regionName(c, settings.language)}</option>)}
          </select>
        ) : <p className="text-xs text-slate-700">{t('The rest of the route stays in this country.')}</p>
      )}
      {kind === 'other' && (
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={500}
          placeholder={t('e.g. the pass is closed with snow; add a rest day in the next town')}
          className="w-full rounded-sm border border-emerald-200 bg-white px-2 py-1 text-xs" />
      )}
      <button onClick={send} disabled={!ready || busy}
        className="flex w-full items-center justify-center gap-1.5 rounded-md bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50">
        {busy && <Loader2 size={13} className="animate-spin" />}{t('Re-plan the rest of the trip')}
      </button>
      <p className="text-[10px] leading-snug text-slate-500">{t('The planner makes a new plan from where you are. If you save it, it replaces this saved trip.')}</p>
    </div>
  );
};

export default ReplanPanel;
