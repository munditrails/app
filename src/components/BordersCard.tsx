// "Borders and papers", in the planner under the safety section: the countries the route enters (in order), what the
// traveller's passport needs in each, and for trips with their own vehicle the driving papers. Ends with a short
// "before you go" list. It points to official advice for every country: rules change and depend on the person.
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, ExternalLink, Stamp } from 'lucide-react';
import { useSettings } from '../lib/settings';
import { bordersFor, countriesAlong, CountryOnRoute, flag, loadDriving, loadVisas, Borders, BorderRow, CheckItem, DrivingFile, VisaFile } from '../lib/borders';
import PassportSelect, { regionName } from './PassportSelect';
import { cn } from '../lib/utils';

type LatLng = { lat: number; lng: number };

const VISA_STYLE: Record<string, { label: string; color: string }> = {
  free: { label: 'No visa', color: '#047857' },
  arrival: { label: 'Visa on arrival', color: '#0e7490' },
  eta: { label: 'Online travel authorisation', color: '#b45309' },
  evisa: { label: 'e-Visa before you go', color: '#c2410c' },
  visa: { label: 'Visa before you go', color: '#b91c1c' },
  no: { label: 'Entry not allowed', color: '#7f1d1d' },
};

/** Loads the countries along the route and the data for the chosen passport. */
export function useBorders(paths: LatLng[][], vehicle: boolean): { borders: Borders | null; passport: string; loading: boolean; visaDate: string } {
  const { settings } = useSettings();
  const passport = settings.passport || '';
  const [countries, setCountries] = useState<CountryOnRoute[] | null>(null);
  const [visas, setVisas] = useState<VisaFile | null>(null);
  const [driving, setDriving] = useState<DrivingFile | null>(null);
  const key = useMemo(() => paths.map(p => `${p.length}:${p[0]?.lat},${p[0]?.lng}:${p[p.length - 1]?.lat}`).join('|'), [paths]);

  useEffect(() => {
    let cancelled = false;
    if (!paths.some(p => p.length > 1)) { setCountries(null); return; }
    countriesAlong(paths.map(p => p.map(x => [x.lat, x.lng] as [number, number])))
      .then(c => { if (!cancelled) setCountries(c); })
      .catch(err => { console.warn('Borders', err); if (!cancelled) setCountries([]); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    let cancelled = false;
    setVisas(null);
    if (passport) loadVisas(passport).then(v => { if (!cancelled) setVisas(v); });
    return () => { cancelled = true; };
  }, [passport]);
  useEffect(() => { if (vehicle) loadDriving().then(setDriving); }, [vehicle]);

  const borders = useMemo(() => (countries ? bordersFor(countries, passport || null, visas, vehicle ? driving : null, vehicle) : null), [countries, passport, visas, driving, vehicle]);
  return { borders, passport, loading: !countries || (!!passport && !visas), visaDate: visas?.updated || '' };
}

/** One line of the "before you go" list, in the app's language. */
export function checkText(item: CheckItem, t: (s: string, v?: Record<string, string | number>) => string, names: (codes: string[]) => string): string {
  switch (item.id) {
    case 'no-entry': return t('Your passport is not admitted in {list}: choose another way round.', { list: names(item.countries) });
    case 'visa': return t('Apply for a visa for {list} well ahead: often weeks, sometimes only in your home country.', { list: names(item.countries) });
    case 'evisa': return t('Apply online for an e-visa for {list} before you leave.', { list: names(item.countries) });
    case 'eta': return t('Get the online travel authorisation for {list} before you go.', { list: names(item.countries) });
    case 'arrival': return t('Visa on arrival in {list}: carry the fee in cash (often US dollars or euros) and passport photos.', { list: names(item.countries) });
    case 'schengen': return t('Schengen area ({list}): {days} days in any 180 in total, for all of it together.', { list: names(item.countries), days: item.days });
    case 'passport-validity': return t('Passport validity: check how many months must be left on your passport, and how many blank pages you need, for {list}.', { list: names(item.countries) });
    case 'idp': return t('International driving permit ({versions} convention) for {list}: get it at home before you go.', { versions: item.versions.join(' + '), list: names(item.countries) });
    case 'green-card': return t('Ask your insurer for a Green Card valid in {list}.', { list: names(item.countries) });
    case 'insurance-local': return t('Your insurance won’t cover {list}: buy local third-party insurance at the border.', { list: names(item.countries) });
    case 'carnet': return t('Temporary import of the vehicle in {list}: carnet de passages or a permit (ask your automobile club).', { list: names(item.countries) });
    case 'vehicle-docs': return t('Carry the original registration document, your licence and proof of insurance; a letter of permission if the vehicle isn’t in your name.');
  }
}

const Row: React.FC<{ row: BorderRow; vehicle: boolean; first: boolean }> = ({ row, vehicle, first }) => {
  const { t, settings, dist } = useSettings();
  const [open, setOpen] = useState(false);
  const style = row.home ? { label: 'Your country', color: '#475569' } : row.freeMovement ? { label: 'Free movement', color: '#047857' } : row.visa ? VISA_STYLE[row.visa.kind] : null;
  const d = row.driving;
  const notes = [
    d?.passport,
    vehicle && d?.idp ? t('International driving permit: {v} convention.', { v: d.idp.replace('+', ' + ') }) : '',
    vehicle ? d?.greenCard : '', vehicle ? d?.carnet : '', vehicle ? d?.temporaryImport : '',
  ].filter(Boolean) as string[];
  return (
    <li className="rounded-md border border-slate-200 bg-white">
      <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="flex w-full items-start gap-2 p-2 text-left">
        <span className="text-base leading-5" aria-hidden>{flag(row.code)}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-slate-900">{regionName(row.code, settings.language)}</span>
          <span className="block text-[11px] text-slate-500">{first ? t('Start') : t('Border at {d}', { d: dist(row.km, 0) })}</span>
        </span>
        {style && (
          <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold text-white" style={{ background: style.color }}>
            {t(style.label)}{row.visa?.days && !row.home && !row.freeMovement ? ` · ${t('{n} days', { n: row.visa.days })}` : ''}
          </span>
        )}
      </button>
      {open && (
        <div className="space-y-1.5 border-t border-slate-100 p-2 text-[12px] text-slate-700">
          {notes.length ? notes.map((n, i) => <p key={i}>{n}</p>) : <p className="text-slate-500">{t('Nothing more noted for this country.')}</p>}
          {d && (
            <a href={`${d.url}/entry-requirements`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline">
              {t('Official advice (UK government)')}<ExternalLink size={11} />
            </a>
          )}
        </div>
      )}
    </li>
  );
};

const BordersCard: React.FC<{ paths: LatLng[][]; vehicle: boolean }> = ({ paths, vehicle }) => {
  const { t, settings, locale } = useSettings();
  const [open, setOpen] = useState(false);
  const { borders, passport, loading, visaDate } = useBorders(paths, vehicle);
  const visaDay = visaDate ? new Date(`${visaDate}T00:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
  if (borders && borders.crossings === 0 && !vehicle) return null;
  const names = (codes: string[]) => codes.map(c => regionName(c, settings.language)).join(', ');
  const toApply = borders?.rows.filter(r => r.apply).length || 0;
  const summary = !borders ? t('Checking the route…') : [
    borders.crossings === 0 ? t('No borders') : t(borders.crossings === 1 ? '1 border' : '{n} borders', { n: borders.crossings }),
    !passport ? t('choose your passport') : toApply ? t(toApply === 1 ? '1 visa or permit to get' : '{n} visas or permits to get', { n: toApply }) : borders.crossings ? t('no visas to get in advance') : '',
  ].filter(Boolean).join(' · ');

  return (
    <section className="rounded-lg border border-indigo-200 bg-indigo-50/40">
      <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="flex w-full items-start gap-1.5 p-2.5 text-left">
        {open ? <ChevronDown size={14} className="mt-0.5 shrink-0 text-indigo-800" /> : <ChevronRight size={14} className="mt-0.5 shrink-0 text-indigo-800" />}
        <span className="min-w-0">
          <span className="flex items-center gap-1.5 text-sm font-bold uppercase tracking-wider text-indigo-800"><Stamp size={14} />{t('Borders and papers')}</span>
          <span className={cn('block text-xs', toApply ? 'font-semibold text-orange-700' : 'text-slate-600')}>{summary}</span>
        </span>
      </button>
      {open && (
        <div className="space-y-2.5 px-2.5 pb-2.5">
          <label className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-600">{t('Passport')}</span>
            <PassportSelect className="h-8 min-w-0 flex-1 rounded-sm border border-indigo-100 bg-white px-2 text-xs" />
          </label>
          {borders && (
            <ol className="space-y-1.5">
              {borders.rows.map((r, i) => <Row key={r.code} row={r} vehicle={vehicle} first={i === 0} />)}
            </ol>
          )}
          {borders && borders.checklist.length > 0 && (
            <div className="rounded-md border border-orange-200 bg-orange-50 p-2">
              <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-orange-800">{t('Before you go')}</p>
              <ul className="list-disc space-y-1 pl-4 text-[12px] text-slate-800">
                {borders.checklist.map(item => <li key={item.id}>{checkText(item, t, names)}</li>)}
              </ul>
            </div>
          )}
          {loading && passport && <p className="text-[11px] text-slate-500">{t('Loading…')}</p>}
          <p className="text-[10px] leading-snug text-slate-500">
            {visaDate
              ? t('Visa rules: Passport Index data, updated {date}. Driving notes: UK government travel advice. Rules change and depend on your situation: check with the embassy or official sites before you go.', { date: visaDay })
              : t('Driving notes: UK government travel advice. Rules change and depend on your situation: check with the embassy or official sites before you go.')}
          </p>
        </div>
      )}
    </section>
  );
};

export default BordersCard;
