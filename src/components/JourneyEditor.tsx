// Editing a journey by hand: title, people, summary, and per stop its name, date, how they got there, text and photo;
// then drawing the lines again. Used before sending ("Add your journey") and in the admins' review.
import React, { useState } from 'react';
import { Loader2, Route as RouteIcon } from 'lucide-react';
import { useSettings } from '../lib/settings';
import type { Journey, LegKind } from '../lib/inspiration';
import { routeLegs } from '../lib/journeyBuild';

interface Props {
  journey: Journey;
  onChange: (journey: Journey) => void;
  /** The traveller's own GPS tracks: legs they cover follow them when the lines are drawn again. */
  tracks?: [number, number][][];
}

const box = 'rounded-md border border-slate-300 bg-white px-2 py-1 text-xs focus:border-emerald-500 focus:outline-none';
const field = `w-full ${box}`;
const HOW: [LegKind, string][] = [['ride', 'By road'], ['boat', 'Boat or river'], ['ferry', 'Ferry'], ['train', 'Train'], ['truck', 'Truck'], ['bus', 'Bus'], ['walk', 'On foot'], ['flight', 'Flight']];

const JourneyEditor: React.FC<Props> = ({ journey: j, onChange, tracks = [] }) => {
  const { t } = useSettings();
  const [redrawing, setRedrawing] = useState('');
  const [problem, setProblem] = useState('');
  const editStop = (i: number, change: Partial<Journey['stops'][number]>) =>
    onChange({ ...j, stops: j.stops.map((s, k) => (k === i ? { ...s, ...change } : s)) });
  // Changed how they got somewhere and the line no longer fits: say so by the button.
  const stale = j.stops.some((s, i) => i > 0 && j.legs[i - 1] && (s.by || 'ride') !== j.legs[i - 1].by);

  const redraw = async () => {
    setProblem('');
    setRedrawing(t('Drawing the lines…'));
    try {
      const legs = await routeLegs(j.stops, step => setRedrawing(`${t('Drawing the lines…')} ${step.replace('routes ', '')}`), tracks, j.legs);
      onChange({ ...j, legs, km: legs.reduce((sum, l) => sum + l.km, 0) });
    } catch { setProblem(t('Couldn\'t draw the lines; try again.')); }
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
              <select value={s.by || 'ride'} onChange={e => editStop(i, { by: e.target.value === 'ride' ? undefined : e.target.value as LegKind })} aria-label={t('How they got here')} className={`${box} text-[11px]`}>
                {HOW.map(([k, label]) => <option key={k} value={k}>{t('Got here:')} {t(label)}</option>)}
              </select>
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
      <div className="space-y-1">
        <button onClick={() => void redraw()} disabled={Boolean(redrawing)}
          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold disabled:opacity-60 ${stale ? 'border-amber-400 bg-amber-50 text-amber-900' : 'border-slate-300 text-slate-700 hover:bg-slate-50'}`}>
          {redrawing ? <Loader2 size={12} className="animate-spin" /> : <RouteIcon size={12} />}{redrawing || t('Redraw the lines')}
        </button>
        <p className="text-[10.5px] text-slate-500">{t('After changing how they got to a stop: roads by road, boats along the river or ferry line where the map knows it. The places stay where they are.')}{tracks.length > 0 ? ` ${t('Legs covered by your GPS track follow it.')}` : ''}</p>
        {problem && <p className="text-[11px] text-red-600">{problem}</p>}
      </div>
    </div>
  );
};

export default JourneyEditor;
