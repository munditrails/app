// The "Feedback" tab on the right edge (for everyone): what kind, a few words, up to 3 screenshots (pasted, chosen, or
// captured from the screen where the browser can) and the trip. Sent to /api/feedback: the AI reads it first and
// answers the person; then it's emailed to the admin (and becomes an issue, if set up). FEEDBACK_BUTTON=off hides it.
import React, { useEffect, useRef, useState } from 'react';
import { MessageSquarePlus, X, Loader2, ImagePlus, Check, Camera } from 'lucide-react';
import { useSettings } from '../lib/settings';
import { authFetch } from '../lib/account';
import { cn } from '../lib/utils';

const KINDS = [['bug', "Something's wrong"], ['plan', 'Trip plan was off'], ['idea', 'Idea'], ['other', 'Other']] as const;

interface Props {
  /** Where the tester is and their trip, added to what they write (only when they keep the box ticked). */
  context: () => { view: string; trip?: unknown };
  signedIn: boolean;
}

const MAX_SHOTS = 3;

/** An image (or video frame), shrunk to at most 1600 px wide, as JPEG (keeps it under ~1 MB). */
function toJpeg(source: CanvasImageSource, width: number, height: number): string {
  const scale = Math.min(1, 1600 / width);
  const c = document.createElement('canvas');
  c.width = Math.round(width * scale); c.height = Math.round(height * scale);
  c.getContext('2d')!.drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82);
}

/** A screenshot file, shrunk. */
async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = url; });
    return toJpeg(img, img.width, img.height);
  } finally { URL.revokeObjectURL(url); }
}

/** Computers: the browser asks which tab or screen to share, and one picture of it is taken (nothing is recorded). */
const canCapture = () => typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getDisplayMedia) && !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
async function captureScreen(): Promise<string> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'browser' } as MediaTrackConstraints, audio: false, preferCurrentTab: true } as DisplayMediaStreamOptions);
  try {
    const video = document.createElement('video');
    video.muted = true; video.srcObject = stream;
    await video.play();
    // Let the first real frame arrive.
    await new Promise(r => setTimeout(r, 300));
    return toJpeg(video, video.videoWidth, video.videoHeight);
  } finally { stream.getTracks().forEach(tr => tr.stop()); }
}

const FeedbackButton: React.FC<Props> = ({ context, signedIn }) => {
  const { t, settings } = useSettings();
  const mode = typeof window !== 'undefined' ? window.__APP_CONFIG__?.feedback || 'testers' : 'off';
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<string>('bug');
  const [text, setText] = useState('');
  const [withTrip, setWithTrip] = useState(true);
  const [images, setImages] = useState<string[]>([]);
  const [reply, setReply] = useState('');
  const [capturing, setCapturing] = useState(false);
  const addImage = (img: string) => setImages(prev => [...prev, img].slice(0, MAX_SHOTS));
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
      if (file) { e.preventDefault(); addImage(await shrink(file)); }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [open]);

  if (mode === 'off') return null;

  const capture = async () => {
    // Hide the form so it isn't in the picture.
    setCapturing(true);
    try { addImage(await captureScreen()); } catch { /* cancelled, or not allowed */ } finally { setCapturing(false); }
  };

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
        body: JSON.stringify({ kind, text, language: settings.language, context: { ...where, signedIn, ...(withTrip && trip ? { trip } : {}) }, images }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setState('sent'); setText(''); setImages([]); setReply(String(data.reply || ''));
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
      {open && !capturing && (
        <div role="dialog" aria-modal="false" aria-label={t('Send feedback')}
          className="fixed bottom-3 right-3 z-[120] max-h-[calc(100dvh-1.5rem)] overflow-y-auto w-[min(360px,calc(100vw-1.5rem))] rounded-xl border border-[#d6cbb3] bg-[#faf6ec] p-3 shadow-2xl">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-bold text-emerald-900">{t('Feedback for Munditrails')}</p>
            <button onClick={() => { setOpen(false); if (state === 'sent') { setState('idle'); setReply(''); } }} aria-label={t('Close')} className="rounded p-1 text-slate-500 hover:bg-slate-200/60"><X size={16} /></button>
          </div>
          {state === 'sent' ? (
            <div className="space-y-3 py-2">
              <p className="flex items-center gap-2 text-sm font-semibold text-emerald-800"><Check size={18} />{t('Thank you! It went straight to the team.')}</p>
              {reply && <p className="whitespace-pre-wrap rounded-md border border-emerald-100 bg-white p-2 text-xs text-slate-700">{reply}</p>}
              <button onClick={() => { setState('idle'); setReply(''); }} className="text-xs font-semibold text-emerald-700 hover:underline">{t('Send something else')}</button>
            </div>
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
                <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={async e => { for (const f of [...(e.target.files || [])].slice(0, MAX_SHOTS)) addImage(await shrink(f)); e.target.value = ''; }} />
                {images.map((img, i) => (
                  <span key={i} className="flex items-center gap-0.5"><img src={img} alt="" className="h-8 w-12 rounded border object-cover" />
                    <button onClick={() => setImages(prev => prev.filter((_, j) => j !== i))} className="text-slate-400 hover:text-red-600" aria-label={t('Remove the screenshot')}><X size={12} /></button></span>
                ))}
                {images.length < MAX_SHOTS && (
                  <button onClick={() => fileRef.current?.click()} className="flex items-center gap-1 font-semibold text-emerald-700 hover:underline"><ImagePlus size={13} />{t('Screenshot')}</button>
                )}
                {images.length < MAX_SHOTS && canCapture() && (
                  <button onClick={capture} className="flex items-center gap-1 font-semibold text-emerald-700 hover:underline"><Camera size={13} />{t('Capture this screen')}</button>
                )}
              </div>
              <p className="text-[10px] text-slate-400">{canCapture() ? t('Tip: paste a screenshot with Ctrl+V. The page you are on is added automatically.') : t('Tip: take a screenshot with your phone, then add it here. The page you are on is added automatically.')}</p>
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
