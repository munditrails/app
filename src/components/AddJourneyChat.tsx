// "Add your journey": a chat at the bottom of the Inspiration map. The traveller shares links to their blog, sends
// documents and GPS tracks (several at once: PDF, Word, text, GPX, KML, KMZ, photos) or describes the route; after each
// turn the AI's version is drawn on the globe (only theirs shows), following their own tracks where they cover it. They
// can edit it by hand at any time (the AI keeps the edits). When they're happy they tick the responsibility box and send
// it: it's saved for review, screened, and the admin decides.
import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronUp, Loader2, Map as MapIcon, MessageSquare, Paperclip, Pencil, Send, X } from 'lucide-react';
import { auth } from '../firebase';
import { authFetch } from '../lib/account';
import { useSettings } from '../lib/settings';
import type { Journey } from '../lib/inspiration';
import { buildJourney, JourneyDraft } from '../lib/journeyBuild';
import { ChatTurn, saveSubmission } from '../lib/inspirationStore';
import { cn } from '../lib/utils';
import { readJourneyFile } from '../lib/journeyFiles';
import JourneyEditor from './JourneyEditor';

const COLORS = ['#0f766e', '#c2410c', '#1d4ed8', '#be185d', '#4338ca', '#15803d', '#a16207', '#7e22ce'];
const MAX_FILES_MB = 10;
const MAX_FILES = 8;
type Pt = [number, number];
type SentFile = { fileName: string; mimeType?: string; data?: string; text?: string };

interface Props {
  preview: Journey | null;
  onPreview: (journey: Journey | null) => void;
  onClose: () => void;
  /** Opens the login dialog (sending needs an account). */
  onLogin: () => void;
}

/** The current draft with the traveller's hand edits on the map version (names, dates, how, texts, removed photos). */
export function withEdits(draft: JourneyDraft | null, shown: Journey | null): JourneyDraft | null {
  if (!draft || !shown) return draft;
  const same = draft.stops.length === shown.stops.length;
  return {
    ...draft, title: shown.title, who: shown.who, when: shown.when, vehicle: shown.vehicle, summary: shown.summary,
    stops: same ? draft.stops.map((d, i) => {
      const s = shown.stops[i];
      const ferry = s.by === 'ferry' && s.ferry ? { ferryFrom: s.ferry.from, ferryTo: s.ferry.to } : {};
      return { ...d, name: s.name, date: s.date || '', by: i === 0 ? d.by : (s.by || 'ride'), text: s.text, ...(s.photo ? {} : { noPhoto: true }), ...ferry };
    }) : draft.stops,
  };
}

const AddJourneyChat: React.FC<Props> = ({ preview, onPreview, onClose, onLogin }) => {
  const { t, locale } = useSettings();
  const [messages, setMessages] = useState<ChatTurn[]>(() => [{ role: 'assistant', text: t('How would you like to add your journey? Share links to your blog, send documents and GPS tracks (PDF, Word, text, GPX, KML; several at once), or describe the route to me.') }]);
  const [input, setInput] = useState('');
  // Folded to a thin bar, to check the route on the map behind it.
  const [folded, setFolded] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [editing, setEditing] = useState(false);
  // The traveller's GPS tracks (GPX/KML/KMZ): the legs they cover follow them.
  const tracks = useRef<Pt[][]>([]);
  const [draft, setDraft] = useState<JourneyDraft | null>(null);
  const [ready, setReady] = useState(false);
  const [materials, setMaterials] = useState<string[]>([]);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [sent, setSent] = useState(false);
  const [color] = useState(() => COLORS[Math.floor(Math.random() * COLORS.length)]);
  const list = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // What they shared, sent again with later turns so the AI can go back to it ("add more from the PDF").
  const lastSource = useRef<{ urls: string[]; files: SentFile[] } | null>(null);

  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' }); }, [messages, busy]);

  const send = async () => {
    const text = input.trim();
    if ((!text && !files.length) || busy) return;
    setProblem('');
    setEditing(false);
    const urls = [...new Set(text.match(/https?:\/\/[^\s<>"')]+/gi) || [])].slice(0, 3);
    const sending = files;
    const names = sending.map(f => f.name).join(', ');
    const said = text || t('(sent {file})', { file: names });
    const history: ChatTurn[] = [...messages, { role: 'user', text: sending.length && text ? `${text} (${t('sent {file}', { file: names })})` : said }];
    setMessages(history);
    setInput('');
    setFiles([]);
    setBusy(urls.length && !sending.length ? t('Reading your page…') : sending.length ? t('Reading your document…') : t('Thinking…'));
    try {
      if (sending.reduce((n, f) => n + f.size, 0) > MAX_FILES_MB * 1024 * 1024) throw new Error(t('Those files are too big together ({mb} MB at most); send them in turns.', { mb: MAX_FILES_MB }));
      const read = await Promise.all(sending.map(readJourneyFile));
      const sent: SentFile[] = read.map(r => (r.kind === 'binary' ? { fileName: r.name, mimeType: r.mimeType, data: r.data } : { fileName: r.name, text: r.text }));
      for (const r of read) if (r.kind === 'track') tracks.current.push(...r.tracks);
      const current = withEdits(draft, preview);
      const payload: Record<string, unknown> = { messages: history.slice(1), draft: current, language: locale };
      if (urls.length || sent.length) {
        payload.urls = urls;
        payload.files = sent;
        lastSource.current = { urls, files: sent };
      } else if (lastSource.current) Object.assign(payload, lastSource.current, { again: true });
      const res = await authFetch('/api/journey-chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `${res.status}`);
      if (urls.length) setMaterials(m => [...m, ...urls]);
      if (sending.length) setMaterials(m => [...m, ...sending.map(f => `document: ${f.name}`)]);
      const next = data.journey as JourneyDraft;
      // Photos they removed stay removed when the AI keeps the stop.
      if (next?.stops && current) for (const s of next.stops) if (current.stops.find(c => c.place === s.place && c.name === s.name)?.noPhoto) s.noPhoto = true;
      setDraft(next);
      setReady(Boolean(data.ready));
      let note = '';
      if (next?.stops?.length) {
        setBusy(t('Drawing it on the map…'));
        const { journey, skipped } = await buildJourney(next, step => setBusy(t('Building the map: {step}…', { step })), color, tracks.current);
        onPreview({ ...journey, id: 'my-journey' });
        if (skipped.length) note = ' ' + t('(Not found on the map: {places}.)', { places: skipped.join(', ') });
      }
      setMessages(m => [...m, { role: 'assistant', text: (data.reply || t('Here it is on the map.')) + note }]);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy('');
    }
  };

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    setProblem('');
    setFiles(f => [...f, ...Array.from(list)].slice(0, MAX_FILES));
  };

  const submit = async () => {
    if (!preview || !agreed) return;
    const user = auth.currentUser;
    if (!user) { onLogin(); setProblem(t('Log in (or create an account) to send your journey, then press Send again.')); return; }
    setProblem('');
    setBusy(t('Sending…'));
    try {
      const id = await saveSubmission({ ...preview, id: `sub-${Date.now()}` }, messages, materials, user.uid, user.email || undefined);
      // The first screening and the email to the admin run on the server; the journey is saved either way.
      await authFetch('/api/submit-journey', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => null);
      setSent(true);
      setMessages(m => [...m, { role: 'assistant', text: t('Thank you! Your journey was sent for review. We check every journey before it appears on the map; this usually takes a few days.') }]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Firestore's "Missing or insufficient permissions": the database refused (its rules); nothing is lost here.
      setProblem(/permission/i.test(msg)
        ? t("Couldn't send it: the server refused to save it. Your journey is still here; please try again later or tell us via Feedback.")
        : `${t("Couldn't send it")}: ${msg}`);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className={cn('absolute inset-x-2 bottom-2 z-20 mx-auto flex max-w-[640px] flex-col overflow-hidden rounded-xl border border-slate-300 bg-[#fffcf4] shadow-2xl md:bottom-4 md:left-[392px] md:right-4',
      folded ? 'max-h-none' : 'max-h-[62dvh]')}>
      <div className={cn('flex items-center justify-between gap-2 px-3 py-2', !folded && 'border-b border-slate-200')}>
        <button onClick={() => setFolded(f => !f)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left" aria-expanded={!folded}>
          <p className="text-xs font-bold uppercase tracking-wide text-emerald-800">{t('Add your journey')}</p>
          {folded && <span className="truncate text-[11px] text-slate-500">{t('Tap to go back to the chat')}</span>}
        </button>
        {preview && !sent && !folded && (
          <button onClick={() => setEditing(e => !e)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100">
            {editing ? <><MessageSquare size={13} />{t('Done editing')}</> : <><Pencil size={13} />{t('Edit')}</>}
          </button>
        )}
        <button onClick={() => setFolded(f => !f)}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100">
          {folded ? <><ChevronUp size={13} />{t('Show chat')}</> : <><MapIcon size={13} />{t('See the map')}</>}
        </button>
        <button onClick={() => { onPreview(null); onClose(); }} aria-label={t('Close')} className="rounded p-1 text-slate-500 hover:bg-slate-100"><X size={15} /></button>
      </div>
      <div className={cn('flex min-h-0 flex-1 flex-col', folded && 'hidden')}>
      {editing && preview && !sent ? (
        <div className="min-h-[90px] flex-1 overflow-y-auto px-3 py-2">
          <p className="mb-1.5 text-[11px] text-slate-600">{t('Change anything by hand; the map follows. The assistant keeps your changes when you go back to the chat.')}</p>
          <JourneyEditor journey={preview} onChange={j => onPreview(j)} tracks={tracks.current} onRedrawn={() => { if (window.matchMedia?.('(max-width: 767px)').matches) setFolded(true); }} />
        </div>
      ) : (
      <div ref={list} className="min-h-[90px] flex-1 space-y-2 overflow-y-auto px-3 py-2">
        {messages.map((m, i) => (
          <div key={i} className={cn('max-w-[85%] whitespace-pre-wrap rounded-lg px-2.5 py-1.5 text-xs leading-relaxed',
            m.role === 'user' ? 'ml-auto bg-emerald-700 text-white' : 'bg-white text-slate-800 shadow-sm ring-1 ring-slate-200')}>{m.text}</div>
        ))}
        {busy && <p className="flex items-center gap-1.5 text-[11px] text-slate-500"><Loader2 size={12} className="animate-spin" />{busy}</p>}
        {problem && <p className="text-[11px] text-red-600">{problem}</p>}
      </div>
      )}
      {preview && !sent && !editing && (
        <div className="space-y-1.5 border-t border-slate-200 bg-emerald-50/60 px-3 py-2">
          <label className="flex cursor-pointer items-start gap-2 text-[11px] leading-snug text-slate-700">
            <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} className="mt-0.5 accent-emerald-700" />
            <span>{t('I confirm this is my own journey (or I have the right to share it), that the facts are true to the best of my knowledge, and that I am responsible for the text and material I send.')}</span>
          </label>
          <button onClick={submit} disabled={!agreed || Boolean(busy)}
            className="flex w-full items-center justify-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50">
            <Check size={13} />{ready ? t('Send for review') : t('Send for review as it is')}
          </button>
        </div>
      )}
      {!sent && !editing && (
        <div className="flex items-end gap-1.5 border-t border-slate-200 px-2 py-2">
          <input ref={fileInput} type="file" multiple accept=".pdf,.docx,.doc,.txt,.md,.gpx,.kml,.kmz,.html,.htm,image/*" className="hidden" onChange={e => { addFiles(e.target.files); e.target.value = ''; }} />
          <button onClick={() => fileInput.current?.click()} aria-label={t('Attach files')} title={t('Attach files: PDF, Word, text, GPX, KML, photos')} className="rounded-md p-2 text-slate-500 hover:bg-slate-100"><Paperclip size={16} /></button>
          <div className="min-w-0 flex-1">
            {files.length > 0 && (
              <div className="mb-1 flex flex-wrap gap-1">
                {files.map((f, i) => (
                  <span key={i} className="inline-flex max-w-full items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10.5px] text-slate-600">
                    <Paperclip size={10} /><span className="truncate">{f.name}</span>
                    <button onClick={() => setFiles(list => list.filter((_, k) => k !== i))} aria-label={t('Remove')} className="text-slate-400 hover:text-slate-700"><X size={10} /></button>
                  </span>
                ))}
              </div>
            )}
            <textarea value={input} onChange={e => setInput(e.target.value)} rows={2} aria-label={t('Message')}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
              placeholder={t('A link, or tell me where you went…')}
              className="w-full resize-none rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-emerald-400 focus:outline-none" />
          </div>
          <button onClick={send} disabled={Boolean(busy) || (!input.trim() && !files.length)} aria-label={t('Send')}
            className="rounded-md bg-emerald-700 p-2 text-white hover:bg-emerald-800 disabled:opacity-40"><Send size={16} /></button>
        </div>
      )}
      </div>
    </div>
  );
};

export default AddJourneyChat;
