// The "Feedback" tab on the right edge (for testers): what kind, a few words, an optional screenshot and the trip.
// Sent to /api/feedback, which opens an issue in the private feedback repository; Claude reviews them every day and
// reports to the owner with yes/no proposals. Shown to Pro users ('testers', the default), all logged-in users ('all'),
// or nobody ('off'), set with FEEDBACK_BUTTON on the server.
import React, { useEffect, useRef, useState } from 'react';
import { MessageSquarePlus, X, Loader2, ImagePlus, Check } from 'lucide-react';
import { useSettings } from '../lib/settings';
import { useAccount, authFetch } from '../lib/account';
import { cn } from '../lib/utils';

const KINDS = [['bug', "Something's wrong"], ['plan', 'Trip plan was off'], ['idea', 'Idea'], ['other', 'Other']] as const;

interface Props {
  /** Where the tester is and their trip, added to what they write (only when they keep the box ticked). */
  context: () => { view: string; trip?: unknown };
  signedIn: boolean;
}

/** A screenshot file, shrunk to at most 1600 px wide and sent as JPEG (keeps it under ~1 MB). */
async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = url; });
    const scale = Math.min(1, 1600 / img.width);
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}

const FeedbackButton: React.FC<Props> = ({ context, signedIn }) => {
  const { t, settings } = useSettings();
  const account = useAccount();
  const mode = typeof window !== 'undefined' ? window.__APP_CONFIG__?.feedback || 'testers' : 'off';
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<string>('bug');
  const [text, setText] = useState('');
  const [withTrip, setWithTrip] = useState(true);
  const [image, setImage] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  // A screenshot pasted while the form is open (Ctrl+V / Cmd+V) is attached.
  useEffect(() => {
    if (!open) return;
    const onPaste = async (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/'));
      if (file) { e.preventDefault(); setImage(await shrink(file)); }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [open]);

  const visible = signedIn && (mode === 'all' || (mode === 'testers' && account.plan === 'pro'));
  if (!visible) return null;

  const send = async () => {
    if (!text.trim()) return;
    setState('sending'); setError('');
    const { view, trip } = context();
    const where = {
      view, page: window.location.pathname + window.location.search, language: settings.language, units: settings.units,
      screen: `${window.innerWidth}×${window.innerHeight}`, device: navigator.userAgent.slice(0, 160),
      version: window.__APP_CONFIG__?.version || '', at: new Date().toISOString(),
    };
    try {
      const res = await authFetch('/api/feedback', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, text, context: { ...where, ...(withTrip && trip ? { trip } : {}) }, ...(image ? { image } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setState('sent'); setText(''); setImage(null);
      setTimeout(() => { setOpen(false); setState('idle'); }, 2200);
    } catch (err) {
      setState('error'); setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <>
      {!open && (
        <button onClick={() => setOpen(true)} title={t('Send feedback')}
          className="fixed right-0 top-1/2 z-40 flex -translate-y-1/2 items-center gap-1 rounded-l-md border border-r-0 border-emerald-800 bg-emerald-700 px-1.5 py-2.5 text-[11px] font-bold uppercase tracking-wide text-white shadow-lg [writing-mode:vertical-rl] hover:bg-emerald-800">
          <MessageSquarePlus size={14} className="rotate-90" />{t('Feedback')}
        </button>
      )}
      {open && (
        <div role="dialog" aria-modal="false" aria-label={t('Send feedback')}
          className="fixed bottom-3 right-3 z-50 w-[min(360px,calc(100vw-1.5rem))] rounded-xl border border-[#d6cbb3] bg-[#faf6ec] p-3 shadow-2xl">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-bold text-emerald-900">{t('Feedback for Munditrails')}</p>
            <button onClick={() => setOpen(false)} aria-label={t('Close')} className="rounded p-1 text-slate-500 hover:bg-slate-200/60"><X size={16} /></button>
          </div>
          {state === 'sent' ? (
            <p className="flex items-center gap-2 py-6 text-sm text-emerald-800"><Check size={18} />{t('Thank you! It went straight to the team.')}</p>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1">
                {KINDS.map(([id, label]) => (
                  <button key={id} onClick={() => setKind(id)} aria-pressed={kind === id}
                    className={cn('rounded-full border px-2 py-0.5 text-[11px] font-semibold', kind === id ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-300 bg-white text-slate-600 hover:bg-emerald-50')}>{t(label)}</button>
                ))}
              </div>
              <textarea autoFocus value={text} onChange={e => setText(e.target.value)} rows={4} maxLength={5000}
                placeholder={kind === 'plan' ? t('What was off? (the route, the days, the places…)') : kind === 'idea' ? t('What would make it better?') : t('What happened, and what did you expect?')}
                className="w-full rounded-md border border-emerald-100 bg-white p-2 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/30" />
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                <label className="flex items-center gap-1"><input type="checkbox" checked={withTrip} onChange={e => setWithTrip(e.target.checked)} />{t('Include my current trip')}</label>
                <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={async e => { const f = e.target.files?.[0]; if (f) setImage(await shrink(f)); e.target.value = ''; }} />
                {image ? (
                  <span className="flex items-center gap-1"><img src={image} alt="" className="h-8 w-12 rounded border object-cover" />
                    <button onClick={() => setImage(null)} className="text-slate-400 hover:text-red-600" aria-label={t('Remove the screenshot')}><X size={12} /></button></span>
                ) : (
                  <button onClick={() => fileRef.current?.click()} className="flex items-center gap-1 font-semibold text-emerald-700 hover:underline"><ImagePlus size={13} />{t('Screenshot')}</button>
                )}
              </div>
              <p className="text-[10px] text-slate-400">{t('Tip: paste a screenshot with Ctrl+V. The page you are on is added automatically.')}</p>
              {state === 'error' && <p className="text-[11px] text-red-700">{error}</p>}
              <button onClick={send} disabled={!text.trim() || state === 'sending'}
                className="flex w-full items-center justify-center gap-1.5 rounded-md bg-emerald-700 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50">
                {state === 'sending' && <Loader2 size={13} className="animate-spin" />}{t('Send')}
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
};

export default FeedbackButton;
