// "Safety on this route", in the planner under the itinerary: the countries the route crosses (in order, with the
// advice level), the advice areas near the road, news incidents (last 24 h) and natural hazards close to it.
// "Show on map" turns on the safety pins over the route map. Data and wording are shared with the Mappa Mundi layer.
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Map as MapIcon, ShieldAlert } from 'lucide-react';
import { useSettings } from '../lib/settings';
import { cn } from '../lib/utils';
import { routeSafety, RouteSafety as Result, NEAR } from '../lib/routeSafety';
import { AreaCard, CountryCard, EventCard, HAZARD, INCIDENT, IncidentCard, LEVEL_COLORS, LEVEL_WORDS, useSafetyData } from './SafetyLayer';
import { placeCountry } from '../lib/placeCountry';

type LatLng = { lat: number; lng: number };

const Row: React.FC<{ color: string; label: React.ReactNode; title: React.ReactNode; extra?: React.ReactNode; onMap?: () => void; children: React.ReactNode }> = ({ color, label, title, extra, onMap, children }) => {
  const { t } = useSettings();
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-md border border-slate-200 bg-white">
      <div className="flex items-start gap-1.5 p-2">
        <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="flex min-w-0 flex-1 items-start gap-2 text-left">
          <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />
          <span className="min-w-0">
            <span className="block text-sm font-semibold leading-snug text-slate-900">{title}</span>
            <span className="block text-[11px] font-semibold" style={{ color }}>{label}</span>
            {extra && <span className="block text-[11px] text-slate-500">{extra}</span>}
          </span>
        </button>
        {onMap && (
          <button onClick={onMap} title={t('Show on the map')} aria-label={t('Show on the map')} className="rounded p-1 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"><MapIcon size={14} /></button>
        )}
      </div>
      {open && <div className="border-t border-slate-100 p-2">{children}</div>}
    </div>
  );
};

const RouteSafety: React.FC<{
  paths: LatLng[][];
  mapOn: boolean;
  onMapToggle: (on: boolean) => void;
  /** Turns the map layer on, moves there and opens the item's card. */
  onShowItem: (kind: 'country' | 'area' | 'incident' | 'event', i: number, at: [number, number]) => void;
}> = ({ paths, mapOn, onMapToggle, onShowItem }) => {
  const { t, settings } = useSettings();
  const [open, setOpen] = useState(false);
  const { data, error } = useSafetyData(true);
  const [result, setResult] = useState<Result | null>(null);
  const [failed, setFailed] = useState(false);
  const key = useMemo(() => paths.map(p => `${p.length}:${p[0]?.lat},${p[0]?.lng}:${p[p.length - 1]?.lat}`).join('|'), [paths]);

  useEffect(() => {
    if (!data || !paths.some(p => p.length > 1)) { setResult(null); return; }
    let cancelled = false;
    setFailed(false);
    routeSafety(paths.map(p => p.map(x => [x.lat, x.lng] as [number, number])), data)
      .then(r => { if (!cancelled) setResult(r); })
      .catch(err => { console.warn('Route safety', err); if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, data]);

  const km = (n: number) => (settings.units === 'imperial' ? t('{n} mi from the route', { n: Math.max(1, Math.round(n / 1.609)) }) : t('{n} km from the route', { n: Math.max(1, Math.round(n)) }));
  const worst = result?.worst || 0;
  const flagged = result ? result.countries.filter(c => (c.country?.level || 0) >= 2) : [];
  const summary = !result ? (error || failed ? t("Couldn't load the safety data.") : t('Checking the route…'))
    : [
      t(result.countries.length === 1 ? '1 country' : '{n} countries', { n: result.countries.length }),
      worst >= 2 ? t(LEVEL_WORDS[worst]) : t('No travel warnings'),
      result.areas.length ? t(result.areas.length === 1 ? '1 warning area nearby' : '{n} warning areas nearby', { n: result.areas.length }) : '',
      result.incidents.length ? t(result.incidents.length === 1 ? '1 incident in the news' : '{n} incidents in the news', { n: result.incidents.length }) : '',
      result.events.length ? t(result.events.length === 1 ? '1 natural hazard' : '{n} natural hazards', { n: result.events.length }) : '',
    ].filter(Boolean).join(' · ');

  return (
    <section className="rounded-lg border border-red-200 bg-red-50/40">
      <div className="flex items-center gap-2 p-2.5">
        <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="flex min-w-0 flex-1 items-start gap-1.5 text-left">
          {open ? <ChevronDown size={14} className="mt-0.5 shrink-0 text-red-800" /> : <ChevronRight size={14} className="mt-0.5 shrink-0 text-red-800" />}
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 text-sm font-bold uppercase tracking-wider text-red-800"><ShieldAlert size={14} />{t('Safety on this route')}</span>
            <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-600">
              {worst >= 1 && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: LEVEL_COLORS[worst] }} />}{summary}
            </span>
          </span>
        </button>
        <button onClick={() => onMapToggle(!mapOn)} aria-pressed={mapOn}
          className={cn('shrink-0 rounded-md border px-2 py-1 text-[11px] font-semibold', mapOn ? 'border-red-700 bg-red-700 text-white' : 'border-red-300 bg-white text-red-800 hover:bg-red-50')}>
          {mapOn ? t('Hide on map') : t('Show on map')}
        </button>
      </div>
      {open && result && (
        <div className="space-y-3 px-2.5 pb-2.5">
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{t('Countries on the route')}</p>
            {result.countries.map(c => c.country ? (
              <Row key={c.name} color={LEVEL_COLORS[c.country.level]} title={c.name} label={t(LEVEL_WORDS[c.country.level])}
                extra={c.country.recent ? t('Advice changed in the last 2 weeks') : undefined}
                onMap={() => onShowItem('country', c.index, c.country!.at)}>
                <CountryCard c={c.country} />
              </Row>
            ) : (
              <p key={c.name} className="px-1 text-xs text-slate-600">{c.name} <span className="text-slate-500">· {t('no advice found')}</span></p>
            ))}
            {result.countries.length === 0 && <p className="text-xs text-slate-500">{t('No country found along the route.')}</p>}
          </div>
          {result.areas.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{t('Warning areas near the route (UK advice)')}</p>
              {result.areas.map(({ area, index, km: d }) => (
                <Row key={index} color={LEVEL_COLORS[area.level]} title={`${area.name} · ${area.country}`}
                  label={t(area.level === 4 ? 'Advises against all travel here' : 'Advises against all but essential travel here')} extra={km(d)}
                  onMap={() => onShowItem('area', index, area.at)}>
                  <AreaCard a={area} />
                </Row>
              ))}
            </div>
          )}
          {result.incidents.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{t('In the news, last 24 hours')}</p>
              {result.incidents.map(({ incident: e, index, km: d }) => (
                <Row key={index} color={INCIDENT} title={`${e.place}, ${placeCountry(e.place, e.country, e.at)}`} label={t(e.kind)} extra={km(d)}
                  onMap={() => onShowItem('incident', index, e.at)}>
                  <IncidentCard e={e} />
                </Row>
              ))}
            </div>
          )}
          {result.events.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{t('Natural hazards')}</p>
              {result.events.map(({ event: e, index, km: d }) => (
                <Row key={index} color={HAZARD} title={e.name} label={t(e.level === 'Red' ? 'Red alert' : 'Orange alert')} extra={km(d)}
                  onMap={() => onShowItem('event', index, e.at)}>
                  <EventCard e={e} />
                </Row>
              ))}
            </div>
          )}
          {flagged.length === 0 && !result.areas.length && !result.incidents.length && !result.events.length && result.countries.length > 0 && (
            <p className="text-xs text-emerald-800">{t('Nothing reported along this route right now: normal precautions.')}</p>
          )}
          <p className="text-[10px] text-slate-500">
            {settings.units === 'imperial'
              ? t('Areas within {a} mi, news within {b} mi and hazards within {c} mi of the route.', { a: Math.round(NEAR.area / 1.609), b: Math.round(NEAR.incident / 1.609), c: Math.round(NEAR.event / 1.609) })
              : t('Areas within {a} km, news within {b} km and hazards within {c} km of the route.', { a: NEAR.area, b: NEAR.incident, c: NEAR.event })}{' '}
            {t('A summary only: always read the official advice before you travel.')}
          </p>
        </div>
      )}
    </section>
  );
};

export default RouteSafety;
