// Editing a journey by hand: title, people, summary, and per stop its name, date, how they got there (with the ferry, if
// they took one on the way), text and photo; then drawing the lines again. Used before sending ("Add your journey"), in
// the admins' review, and on published journeys. A bar stays at the bottom while you scroll: redraw, see the map, and
// the caller's own buttons (save, cancel). After a redraw, phones show the map at the changed legs.
import React, { useState } from 'react';
import { Loader2, Map as MapIcon, Route as RouteIcon } from 'lucide-react';
import { useSettings } from '../lib/settings';
import type { Journey, LegKind } from '../lib/inspiration';
import { legsToRedraw, routeLegs } from '../lib/journeyBuild';

interface Props {
  journey: Journey;
  onChange: (journey: Journey) => void;
  /** The traveller's own GPS tracks: legs they cover follow them when the lines are drawn again. */
  tracks?: [number, number][][];
  /** More buttons for the bar at the bottom (save, cancel…). */
  actions?: React.ReactNode;
  /** After a redraw (phones: show the map there). */
  onRedrawn?: () => void;
}

const box = 'rounded-md border border-slate-300 bg-white px-2 py-1 text-xs focus:border-emerald-500 focus:outline-none';
const field = `w-full ${box}`;
const HOW: [LegKind, string][] = [['ride', 'By road'], ['ferry', 'Road with a ferry crossing'], ['boat', 'Boat or river, all the way'], ['train', 'Train'], ['truck', 'Truck'], ['bus', 'Bus'], ['walk', 'On foot'], ['flight', 'Flight']];
const narrow = () => typeof window !== 'undefined' && window.matchMedia?.('(max-width: 767px)').matches;

const JourneyEditor: React.FC<Props> = ({ journey: j, onChange, tracks = [], actions, onRedrawn }) => {
  const { t, locale } = useSettings();
  const [redrawing, setRedrawing] = useState('');
  const [note, setNote] = useState('');
  const editStop = (i: number, change: Partial<Journey['stops'][number]>) =>
    onChange({ ...j, stops: j.stops.map((s, k) => (k === i ? { ...s, ...change } : s)) });
  const todo = legsToRedraw(j.stops, j.legs);
  const stale = todo.length < j.stops.length - 1;

  const redraw = async () => {
    setNote('');
    setRedrawing(t('Drawing the lines…'));
    const missing: string[] = [];
    try {
      const legs = await routeLegs(j.stops, step => setRedrawing(`${t('Drawing the lines…')} ${step.replace('routes ', '')}`), tracks, j.legs, todo, p => missing.push(p));
      const changed = todo.filter(k => legs[k] && j.legs[k] && legs[k].km !== j.legs[k].km)
        .map(k => `${j.stops[k + 1].name}: ${j.legs[k].km.toLocaleString(locale)} → ${legs[k].km.toLocaleString(locale)} km`);
      const next = { ...j, legs, km: legs.reduce((sum, l) => sum + l.km, 0) };
      onChange(next);
      setNote([
        changed.length ? `${t('Changed')}: ${changed.join('; ')}` : t('Drawn again; the lines came out the same.'),
        ...missing.map(p => t('Ferry place not found near this leg: {place}. A known ferry on the way was used instead.', { place: p })),
      ].join(' '));
      // Show where it changed: phones bring the map up, the map frames the changed legs.
      const pts = todo.flatMap(k => legs[k]?.line || []);
      // (A moment later: the map first redraws the journey and frames all of it.)
      const box4 = [Math.min(...pts.map(p => p[1])), Math.min(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0]))];
      if (pts.length) setTimeout(() => window.dispatchEvent(new CustomEvent('mappa-focus', { detail: box4 })), 600);
      if (narrow()) window.dispatchEvent(new Event('mappa-sheet-peek'));
      onRedrawn?.();
    } catch { setNote(t('Couldn\'t draw the lines; try again.')); }
    setRedrawing('');
  };

  return (
    <div className="space-y-1.5">
      <input value={j.title} onChange={e => onChange({ ...j, title: e.target.value })} aria-label={t('Title')} placeholder={t('Title')} className={`${field} font-bold`} />
      <div className="grid grid-cols-2 gap-1.5">
        <input value={j.who} onChange={e => onChange({ ...j, who: e.target.value })} aria-label={t('Who')} placeholder={t('Who')} className={field} />
        <input value={j.when} onChange={e => onChange({ ...j, when: e.target.value })} aria-label={t('When')} placeholder={t('When')} className={field} />
      </div>
      <input value={j.vehicle} onChange={e => onChange({ ...j, vehicle: e.target.value })} aria-label={t('Vehicle')} placeholder={t('Vehicle')} className={field} />
      <textarea value={j.summary} onChange={e => onChange({ ...j, summary: e.target.value })} rows={4} aria-label={t('Summary')} placeholder={t('Summary')} className={field} />
      <ol className="space-y-1">
        {j.stops.map((s, i) => (
          <li key={i} className="space-y-0.5 rounded-md border border-slate-200 bg-white p-1.5">
            <div className="flex gap-1.5">
              <span className="mt-1 w-5 shrink-0 text-[11px] font-bold text-slate-500">{i + 1}.</span>
              <input value={s.name} onChange={e => editStop(i, { name: e.target.value })} aria-label={t('Stop name')} className={`${box} min-w-0 flex-1 font-semibold`} />
              <input value={s.date || ''} onChange={e => editStop(i, { date: e.target.value })} aria-label={t('Date')} placeholder={t('Date')} className={`${box} w-24 shrink-0`} />
            </div>
            {i > 0 && (
              <select value={s.by || 'ride'} onChange={e => editStop(i, { by: e.target.value === 'ride' ? undefined : e.target.value as LegKind })} aria-label={t('How they got here')} className={`${box} max-w-full text-[11px]`}>
                {HOW.map(([k, label]) => <option key={k} value={k}>{t('Got here:')} {t(label)}</option>)}
              </select>
            )}
            {i > 0 && s.by === 'ferry' && (
              // Where the ferry left from and arrived; empty: a known car ferry on the way is found.
              <div className="grid grid-cols-2 gap-1.5">
                <input value={s.ferry?.from || ''} onChange={e => editStop(i, { ferry: { from: e.target.value, to: s.ferry?.to || '' } })} aria-label={t('Ferry from')} placeholder={t('Ferry from (e.g. Cujupe)')} className={field} />
                <input value={s.ferry?.to || ''} onChange={e => editStop(i, { ferry: { from: s.ferry?.from || '', to: e.target.value } })} aria-label={t('Ferry to')} placeholder={t('to (e.g. Ponta da Espera, São Luís)')} className={field} />
              </div>
            )}
            <textarea value={s.text} onChange={e => editStop(i, { text: e.target.value })} rows={3} aria-label={t('Text for {place}', { place: s.name })} className={field} />
            {s.photo && (
              // A photo of the wrong thing (a fish called Bonito): take it out.
              <div className="flex items-center gap-2">
                <img src={s.photo.url} alt="" className="h-10 w-14 rounded object-cover" />
                <button onClick={() => editStop(i, { photo: undefined })} className="text-[11px] font-semibold text-red-700 hover:underline">{t('Remove photo')}</button>
              </div>
            )}
          </li>
        ))}
      </ol>
      <p className="text-[10.5px] text-slate-500">{t('After changing how they got to a stop: roads by road, boats along the river or ferry line where the map knows it. The places stay where they are.')}{tracks.length > 0 ? ` ${t('Legs covered by your GPS track follow it.')}` : ''}</p>
      {/* Always in reach while scrolling the stops. */}
      <div className="sticky bottom-0 z-10 -mx-1 space-y-1 border-t border-slate-200 bg-[#fffcf4] px-1 pb-1 pt-1.5">
        {note && <p className="text-[11px] leading-snug text-slate-700">{note}</p>}
        <div className="flex flex-wrap gap-1.5">
          <button onClick={() => void redraw()} disabled={Boolean(redrawing)}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1.5 text-[11px] font-semibold disabled:opacity-60 ${stale ? 'border-amber-400 bg-amber-50 text-amber-900' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>
            {redrawing ? <Loader2 size={12} className="animate-spin" /> : <RouteIcon size={12} />}
            {redrawing || (stale ? t('Redraw {n} changed', { n: todo.length }) : t('Redraw the lines'))}
          </button>
          <button onClick={() => window.dispatchEvent(new Event('mappa-sheet-peek'))} className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 md:hidden">
            <MapIcon size={12} />{t('See map')}
          </button>
          {actions}
        </div>
      </div>
    </div>
  );
};

export default JourneyEditor;
