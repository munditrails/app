import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
const ServiceCheck = lazy(() => import('./ServiceCheck'));
import { Route as RouteIcon, Wallet, FolderOpen, Settings, Navigation, Compass, Menu, User, History, LogOut, ChevronDown } from 'lucide-react';
import { cn } from '../lib/utils';
import PassportSelect from './PassportSelect';
import { useSettings, LANGUAGES, CURRENCIES, Units, Language } from '../lib/settings';
import { useAccount, openPlans } from '../lib/account';
import { PLANS } from '../lib/plans';
import { openPrivacy } from './ConsentBanner';
import InstallHint from './InstallHint';
import TravelProfile from './TravelProfile';
import { BRAND_LABELS, BrandChoice, currentBrandTheme, logoSrc } from '../lib/brand';

export type AppView = 'route' | 'budget' | 'documents' | 'ride' | 'inspire';

const TABS: { id: AppView; label: string; icon: typeof RouteIcon }[] = [
  { id: 'route', label: 'Route', icon: RouteIcon },
  { id: 'budget', label: 'Budget', icon: Wallet },
  { id: 'documents', label: 'Documents', icon: FolderOpen },
  { id: 'ride', label: 'Ride', icon: Navigation },
  { id: 'inspire', label: 'Mappa Mundi', icon: Compass },
];

/** Closes a menu on a click outside it or Escape. */
function useDismiss(open: boolean, setOpen: (v: boolean) => void) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | TouchEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('touchstart', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('touchstart', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return box;
}

/** The settings themselves (units, currency, language, plan, travel profile…), in the gear menu or the phone menu. */
const SettingsPanel: React.FC<{ onClose: () => void; onCheck: () => void; title?: boolean }> = ({ onClose, onCheck, title = true }) => {
  const { settings, update, t } = useSettings();
  const account = useAccount();
  const setOpen = (_: boolean) => onClose();
  const setChecking = (_: boolean) => onCheck();
  const field = 'h-8 w-full rounded-sm border border-emerald-100 bg-white px-2 text-xs';
  return (
    <div className="space-y-3 text-xs">
          {title && <p className="font-bold uppercase text-emerald-800">{t('Settings')}</p>}
          <div className="space-y-1">
            <p className="font-semibold text-slate-600">{t('Distance')}</p>
            <div className="grid grid-cols-2 gap-1" role="group" aria-label={t('Distance')}>
              {([['metric', t('Kilometres')], ['imperial', t('Miles')]] as [Units, string][]).map(([id, label]) => (
                <button key={id} onClick={() => update({ units: id })} aria-pressed={settings.units === id}
                  className={cn('rounded-sm border px-2 py-1.5 font-semibold',
                    settings.units === id ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-emerald-100 hover:bg-emerald-50')}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <label className="block space-y-1">
            <span className="font-semibold text-slate-600">{t('Currency')}</span>
            <select value={settings.currency} onChange={(e) => update({ currency: e.target.value })} className={field}>
              {CURRENCIES.map(c => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="font-semibold text-slate-600">{t('Language')}</span>
            <select value={settings.language} onChange={(e) => update({ language: e.target.value as Language })} className={field}>
              {LANGUAGES.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="font-semibold text-slate-600">{t('Passport')}</span>
            <PassportSelect className={field} />
          </label>
          <label className="block space-y-1">
            <span className="flex items-center justify-between font-semibold text-slate-600">{t('Logo')}
              <img src={logoSrc(currentBrandTheme(settings.brandTheme), false)} srcSet={`${logoSrc(currentBrandTheme(settings.brandTheme), false, 2)} 2x`} alt="" className="h-5 w-auto" />
            </span>
            <select value={settings.brandTheme || 'auto'} onChange={(e) => update({ brandTheme: e.target.value })} className={field}>
              {(Object.keys(BRAND_LABELS) as BrandChoice[]).map(id => <option key={id} value={id}>{t(BRAND_LABELS[id])}</option>)}
            </select>
          </label>
          <p className="text-[10px] text-muted-foreground">{t('Set from your browser’s region at first; saved on this device.')}</p>
          <div className="flex items-center justify-between border-t pt-2">
            <span><span className="font-semibold text-slate-600">{t('Plan')}:</span> {t(PLANS[account.plan].name)}</span>
            <button onClick={() => { setOpen(false); openPlans(); }} className="font-semibold text-emerald-700 hover:underline">{t('See plans')}</button>
          </div>
          <TravelProfile />
          <div className="flex items-center justify-between">
            <button onClick={() => { setOpen(false); openPrivacy(); }} className="text-[11px] font-semibold text-emerald-700 hover:underline">{t('Privacy and cookies')}</button>
            <button onClick={() => { setOpen(false); setChecking(true); }} className="text-[11px] font-semibold text-emerald-700 hover:underline">{t('Check map services')}</button>
          </div>
          <InstallHint compact />
    </div>
  );
};

/** Distance units, currency and language (defaults come from the browser's locale). */
const SettingsMenu: React.FC = () => {
  const { t } = useSettings();
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const box = useDismiss(open, setOpen);
  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        aria-label={t('Settings')}
        title={t('Settings')}
        className={cn('flex h-full items-center rounded-lg px-2.5 py-2 transition-all',
          open ? 'bg-emerald-600 text-white' : 'text-muted-foreground hover:bg-emerald-50 hover:text-emerald-700')}
      >
        <Settings size={15} />
      </button>
      {open && (
        <div className="absolute right-0 top-11 z-30 w-64 rounded-lg border bg-card p-3 shadow-xl">
          <SettingsPanel onClose={() => setOpen(false)} onCheck={() => setChecking(true)} />
        </div>
      )}
      {checking && <Suspense fallback={null}><ServiceCheck onClose={() => setChecking(false)} /></Suspense>}
    </div>
  );
};

/** Phones: the ☰ menu with what doesn't fit in the bar (Budget, Documents, saved trips, Settings). */
const PhoneMenu: React.FC<{ view: AppView; onChange: (view: AppView) => void; documentCount: number; onShowSaved: () => void; signedIn: boolean; unlocked: boolean; hint: boolean }> = ({ view, onChange, documentCount, onShowSaved, signedIn, unlocked, hint }) => {
  const { t } = useSettings();
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const box = useDismiss(open, setOpen);
  const item = 'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2.5 text-left text-sm font-semibold text-slate-700 hover:bg-emerald-50';
  const go = (v: AppView) => { setOpen(false); onChange(v); };
  return (
    <div ref={box} className="relative md:hidden">
      <button onClick={() => setOpen(o => !o)} aria-expanded={open} aria-label={t('Menu')} title={t('Menu')}
        className={cn('flex h-full items-center rounded-lg px-2.5 py-2', open || view === 'budget' || view === 'documents' ? 'bg-emerald-600 text-white' : 'text-slate-600', hint && !open && 'tools-glow')}>
        <Menu size={17} />
      </button>
      {open && (
        <div className="absolute left-0 top-11 z-30 max-h-[75dvh] w-[min(18rem,calc(100vw-1.5rem))] overflow-y-auto rounded-lg border bg-card p-1.5 shadow-xl">
          {unlocked && (<>
          <button onClick={() => go('budget')} className={cn(item, view === 'budget' && 'bg-emerald-50 text-emerald-800', hint && 'tools-glow')}><Wallet size={16} />{t('Budget')}</button>
          <button onClick={() => go('documents')} className={cn(item, view === 'documents' && 'bg-emerald-50 text-emerald-800', hint && 'tools-glow')}>
            <FolderOpen size={16} />{t('Documents')}{documentCount > 0 && <span className="ml-auto rounded-full bg-violet-100 px-1.5 text-[11px] text-violet-700">{documentCount}</span>}
          </button>
          </>)}
          {signedIn && <button onClick={() => { setOpen(false); onShowSaved(); }} className={item}><History size={16} />{t('Saved expeditions')}</button>}
          <div className="my-1 h-px bg-border" />
          <button onClick={() => setSettingsOpen(v => !v)} aria-expanded={settingsOpen} className={item}>
            <Settings size={16} />{t('Settings')}<ChevronDown size={15} className={cn('ml-auto transition-transform', settingsOpen && 'rotate-180')} />
          </button>
          {settingsOpen && <div className="px-2.5 pb-2"><SettingsPanel title={false} onClose={() => setOpen(false)} onCheck={() => { setOpen(false); setChecking(true); }} /></div>}
        </div>
      )}
      {checking && <Suspense fallback={null}><ServiceCheck onClose={() => setChecking(false)} /></Suspense>}
    </div>
  );
};

/** The account: log in, or name, plan, saved trips and sign out. Phones: a round button in the top-right corner.
 *  Larger screens (`bar`): a small one at the end of the view bar, on Mappa Mundi, where the route panel (which has its own) is hidden. */
const AccountButton: React.FC<{ user: { displayName?: string | null; email?: string | null; photoURL?: string | null } | null; onLogin: () => void; onLogout: () => void; onShowSaved: () => void; bar?: boolean }> = ({ user, onLogin, onLogout, onShowSaved, bar = false }) => {
  const { t } = useSettings();
  const account = useAccount();
  const [open, setOpen] = useState(false);
  const box = useDismiss(open, setOpen);
  return (
    <div ref={box} className={bar ? 'relative flex items-center' : 'absolute right-3 top-3 z-20 md:hidden'}>
      {bar && !user ? (
        <button onClick={onLogin} className="flex h-full items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-50">
          <User size={14} />{t('Log in')}
        </button>
      ) : (
        <button onClick={() => (user ? setOpen(o => !o) : onLogin())} aria-label={user ? t('Account') : t('Log in')} title={user ? (user.email || t('Account')) : t('Log in')} aria-expanded={user ? open : undefined}
          className={cn('flex items-center justify-center overflow-hidden rounded-full text-emerald-800',
            bar ? 'mx-1 h-8 w-8 border border-emerald-200 bg-emerald-50' : 'h-11 w-11 border border-white/40 bg-white/90 shadow-xl backdrop-blur-md')}>
          {user?.photoURL ? <img src={user.photoURL} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
            : user ? <span className={cn('font-bold', bar ? 'text-sm' : 'text-base')}>{(user.displayName?.[0] || user.email?.[0] || 'U').toUpperCase()}</span>
            : <User size={20} />}
        </button>
      )}
      {open && user && (
        <div className={cn('absolute right-0 z-30 w-64 rounded-lg border bg-card p-3 text-sm shadow-xl', bar ? 'top-11' : 'top-12')}>
          <p className="truncate font-bold">{user.displayName || t('Explorer')}</p>
          <p className="mb-2 truncate text-xs text-muted-foreground">{user.email}</p>
          <div className="mb-2 flex items-center justify-between rounded-sm bg-emerald-50 px-2 py-1.5 text-xs">
            <span className="font-bold uppercase text-emerald-800">{t(PLANS[account.plan].name)}</span>
            <button onClick={() => { setOpen(false); openPlans(); }} className="font-semibold text-emerald-700">{t('Plans')}</button>
          </div>
          <button onClick={() => { setOpen(false); onShowSaved(); }} className="flex w-full items-center gap-2 rounded-md px-1 py-2 font-semibold text-slate-700"><History size={15} />{t('Saved expeditions')}</button>
          <button onClick={() => { setOpen(false); onLogout(); }} className="flex w-full items-center gap-2 rounded-md px-1 py-2 font-semibold text-emerald-700"><LogOut size={15} />{t('Sign out')}</button>
        </div>
      )}
    </div>
  );
};

/** The switch above the map: Route (the map), Budget, Documents, Ride and Inspire (famous journeys), then Settings.
 *  Phones: ☰ (Budget, Documents, saved trips, Settings) + Route, Ride, Mappa Mundi, and the account top right.
 *  Larger screens: the account at the end of the bar on Mappa Mundi; elsewhere the route panel shows it. */
const ViewTabs: React.FC<{
  view: AppView; onChange: (view: AppView) => void; documentCount: number;
  user?: { displayName?: string | null; email?: string | null; photoURL?: string | null } | null;
  onLogin?: () => void; onLogout?: () => void; onShowSaved?: () => void;
  /** Budget and Documents show once there's a route; `toolsHint`: they just appeared (a hint points at them). */
  toolsUnlocked?: boolean; toolsHint?: boolean; onToolsHintDone?: () => void;
}> = ({ view, onChange, documentCount, user = null, onLogin = () => {}, onLogout = () => {}, onShowSaved = () => {}, toolsUnlocked = true, toolsHint = false, onToolsHintDone = () => {} }) => {
  const { t } = useSettings();
  const tools = (id: AppView) => id === 'budget' || id === 'documents';
  return (
    <>
    <AccountButton user={user} onLogin={onLogin} onLogout={onLogout} onShowSaved={onShowSaved} />
    <nav
      aria-label={t('Views')}
      className={cn('absolute left-1/2 top-3 z-20 flex -translate-x-1/2 gap-1 rounded-xl border border-white/20 bg-white/90 p-1 shadow-xl backdrop-blur-md md:top-6',
        // Inspire: centred over the globe, clear of the journeys panel on the left.
        view === 'inspire' && 'md:left-[calc(50%+190px)]')}
    >
      <PhoneMenu view={view} onChange={onChange} documentCount={documentCount} onShowSaved={onShowSaved} signedIn={Boolean(user)} unlocked={toolsUnlocked} hint={toolsHint} />
      {TABS.filter(({ id }) => toolsUnlocked || !tools(id)).map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          onClick={() => onChange(id)}
          aria-label={t(label)}
          aria-pressed={view === id}
          className={cn(
            'flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-xs font-bold transition-all sm:px-3',
            tools(id) && 'hidden md:flex',
            tools(id) && toolsHint && 'tools-glow',
            view === id ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-900/20' : 'text-muted-foreground hover:bg-emerald-50 hover:text-emerald-700',
          )}
        >
          <Icon size={14} />
          <span className={cn(view !== id && 'hidden min-[420px]:inline')}>{t(label)}</span>
          {id === 'documents' && documentCount > 0 && (
            <span className={cn('rounded-full px-1.5 text-[10px]', view === id ? 'bg-white/25' : 'bg-violet-100 text-violet-700')}>{documentCount}</span>
          )}
        </button>
      ))}
      <span className="mx-0.5 hidden w-px self-stretch bg-border md:block" aria-hidden />
      <div className="hidden md:block"><SettingsMenu /></div>
      {view === 'inspire' && <div className="hidden md:flex"><AccountButton bar user={user} onLogin={onLogin} onLogout={onLogout} onShowSaved={onShowSaved} /></div>}
    </nav>
    {toolsHint && (
      // The first saved trip: the next steps.
      <div role="status" className={cn('absolute left-1/2 top-[4.25rem] z-30 w-[min(22rem,calc(100vw-1.5rem))] -translate-x-1/2 rounded-lg border border-emerald-200 bg-card p-3 text-sm shadow-xl md:top-[5.25rem]',
        view === 'inspire' && 'md:left-[calc(50%+190px)]')}>
        <p className="font-bold text-emerald-800">{t('Trip saved')}</p>
        <p className="mt-1 text-xs text-slate-600">
          <span className="hidden md:inline">{t('Next: plan its budget, and keep your bookings and documents with it, in the Budget and Documents tabs.')}</span>
          <span className="md:hidden">{t('Next: plan its budget, and keep your bookings and documents with it, in the ☰ menu.')}</span>
        </p>
        <div className="mt-2 flex items-center justify-end gap-2">
          <button onClick={onToolsHintDone} className="rounded-md px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100">{t('Got it')}</button>
          <button onClick={() => { onToolsHintDone(); onChange('budget'); }} className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700">{t('Open the budget')}</button>
        </div>
      </div>
    )}
    </>
  );
};

export default ViewTabs;
