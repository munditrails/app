// Usage monitor: so the owner knows when a free plan is running out, by email (Resend, the same as the review emails).
//  - An alert as soon as a service refuses for quota or billing (the AI, MapTiler), at most one per problem every 6 hours.
//  - A daily summary (after 07:00 UTC): AI calls per model, failures, map loads (what MapTiler's plan counts), plans,
//    journeys sent, compared with the free plans' limits.
// Counts live in memory: a restart or deploy on Render starts them again, and the summary says since when it counts.
import type { SubmissionEnv } from './submissions';

/** Free-plan limits to compare with (check your own plan; these are the free tiers when this was written). */
export const FREE = { maptilerMonthly: 100_000, resendDaily: 100, resendMonthly: 3_000 };
const ALERT_EVERY_MS = 6 * 3600_000;
const DIGEST_HOUR_UTC = 7;
/** What the app may report from browsers (anything else is ignored), and how much from one address in a day. */
export const BEACON_KINDS = new Set(['map-route', 'map-globe', 'maptiler-refused']);
const BEACONS_PER_IP_DAY = 300;

interface Period {
  since: string;
  ai: Record<string, { calls: number; failed: number; quota: number }>;
  events: Record<string, number>;
}
const fresh = (): Period => ({ since: new Date().toISOString(), ai: {}, events: {} });

const state = {
  period: fresh(),
  /** Map loads this calendar month (UTC) since the server started. */
  month: { key: new Date().toISOString().slice(0, 7), mapLoads: 0, since: new Date().toISOString() },
  lastDigestDay: '',
  lastAlert: {} as Record<string, number>,
  perIp: { day: '', counts: new Map<string, number>() },
  env: null as SubmissionEnv | null,
  timer: null as ReturnType<typeof setInterval> | null,
};

/** Pure (tested): an error that means "out of quota or credit" rather than a passing fault. */
export function isQuotaError(message = ''): boolean {
  return /\b429\b|RESOURCE_EXHAUSTED|quota|rate.?limit|billing|credit balance|insufficient.?(funds|credit)|\b402\b|payment required/i.test(message);
}

export function recordAi(model: string, error?: string) {
  const a = state.period.ai[model] || (state.period.ai[model] = { calls: 0, failed: 0, quota: 0 });
  a.calls++;
  if (error) a.failed++;
  if (error && isQuotaError(error)) {
    a.quota++;
    void alert(`ai:${model}`, `AI quota reached: ${model}`,
      `The AI model <b>${esc(model)}</b> refused a request for quota or billing:<br><code>${esc(error.slice(0, 300))}</code><br><br>` +
      'Plans fall back to the other provider or the quick reading while this lasts. If it keeps happening, check the limits and billing ' +
      'of this key (Google AI Studio for Gemini, the Anthropic console for Claude) and consider a paid tier.');
  }
}

export function recordEvent(kind: string, n = 1) {
  state.period.events[kind] = (state.period.events[kind] || 0) + n;
  if (kind === 'map-route' || kind === 'map-globe') {
    const key = new Date().toISOString().slice(0, 7);
    if (state.month.key !== key) state.month = { key, mapLoads: 0, since: new Date().toISOString() };
    state.month.mapLoads += n;
    if (state.month.mapLoads === Math.round(FREE.maptilerMonthly * 0.8)) {
      void alert('maptiler-80', 'Map loads at 80% of the MapTiler free plan',
        `${state.month.mapLoads.toLocaleString('en')} map loads this month (counted since ${state.month.since.slice(0, 16).replace('T', ' ')} UTC); ` +
        `the free plan allows about ${FREE.maptilerMonthly.toLocaleString('en')} a month. Check MapTiler's account page and consider upgrading.`);
    }
  }
  if (kind === 'maptiler-refused') {
    void alert('maptiler-refused', 'The map service (MapTiler) is refusing map loads',
      'Browsers reported MapTiler refusing to serve the map (HTTP 403 or 429): usually the monthly limit of the plan, or a key ' +
      'restriction. Check MapTiler\'s account page. The app falls back to the free OpenStreetMap map meanwhile, where it can.');
  }
}

/** A report from a browser (map loaded, map refused): known kinds only, a few hundred per address a day. */
export function beacon(kind: string, ip: string): boolean {
  if (!BEACON_KINDS.has(kind)) return false;
  const day = new Date().toISOString().slice(0, 10);
  if (state.perIp.day !== day) state.perIp = { day, counts: new Map() };
  const n = (state.perIp.counts.get(ip) || 0) + 1;
  state.perIp.counts.set(ip, n);
  if (n > BEACONS_PER_IP_DAY) return false;
  recordEvent(kind);
  return true;
}

/** Pure (tested): the daily summary. */
export function digest(p: Period, month: { mapLoads: number; since: string }, now = new Date()): { subject: string; html: string; text: string } {
  const hours = Math.max(1, (now.getTime() - new Date(p.since).getTime()) / 3600_000);
  const ev = (k: string) => p.events[k] || 0;
  const maps = ev('map-route') + ev('map-globe');
  const aiCalls = Object.values(p.ai).reduce((s, a) => s + a.calls, 0);
  const quota = Object.values(p.ai).reduce((s, a) => s + a.quota, 0);
  const perMonth = Math.round((maps / hours) * 24 * 30);
  const warn: string[] = [];
  if (quota) warn.push(`The AI refused ${quota} request(s) for quota or billing.`);
  if (ev('maptiler-refused')) warn.push('MapTiler refused map loads.');
  if (perMonth > FREE.maptilerMonthly * 0.8) warn.push(`At this pace, about ${perMonth.toLocaleString('en')} map loads a month: near or over MapTiler's free ${FREE.maptilerMonthly.toLocaleString('en')}.`);
  const emails = ev('email');
  if (emails > FREE.resendDaily * 0.8 * (hours / 24)) warn.push(`${emails} emails sent: near Resend's free ${FREE.resendDaily} a day.`);
  const since = p.since.slice(0, 16).replace('T', ' ');
  const rows: [string, string][] = [
    ['AI calls', `${aiCalls}`],
    ...Object.entries(p.ai).sort((a, b) => b[1].calls - a[1].calls).map(([m, a]) => [`· ${m}`, `${a.calls} (${a.failed} failed${a.quota ? `, ${a.quota} over quota` : ''})`] as [string, string]),
    ['Trip plans', `${ev('plan')}`],
    ['Journeys sent for review', `${ev('journey-sent')}`],
    ['Map loads (route + Mappa Mundi)', `${maps}`],
    ['Map loads this month', `${month.mapLoads.toLocaleString('en')} of ~${FREE.maptilerMonthly.toLocaleString('en')} free (counted since ${month.since.slice(0, 10)})`],
    ['Emails sent', `${emails}`],
  ];
  const subject = warn.length ? `Munditrails usage: ${warn.length} thing(s) to check` : 'Munditrails usage: all within the free plans';
  const html = `<div style="font-family:system-ui,sans-serif;max-width:600px">
<h2 style="margin:0 0 4px">${esc(subject)}</h2>
<p style="margin:0 0 12px;color:#555">Since ${esc(since)} UTC (the server's last restart or summary).</p>
${warn.length ? `<ul style="color:#b45309">${warn.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
<table style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="padding:2px 12px 2px 0;color:#555">${esc(k)}</td><td style="padding:2px 0"><b>${esc(v)}</b></td></tr>`).join('')}</table>
<p style="color:#888;font-size:12px">Free plans compared: MapTiler ~${FREE.maptilerMonthly.toLocaleString('en')} map loads a month, Resend ${FREE.resendDaily} emails a day.
The AI's limits depend on the key's tier: an alert comes as soon as it refuses for quota.</p></div>`;
  const text = `${subject}\nSince ${since} UTC\n${warn.map(w => `! ${w}`).join('\n')}\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}`;
  return { subject, html, text };
}

async function alert(key: string, subject: string, html: string) {
  const now = Date.now();
  if (now - (state.lastAlert[key] || 0) < ALERT_EVERY_MS) return;
  state.lastAlert[key] = now;
  console.warn(`[usage] alert: ${subject}`);
  if (state.env) await sendEmail(state.env, `Munditrails alert: ${subject}`, `<div style="font-family:system-ui,sans-serif;max-width:600px">${html}</div>`, subject);
}

async function maybeDigest() {
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  if (!state.env || now.getUTCHours() < DIGEST_HOUR_UTC || state.lastDigestDay === day) return;
  state.lastDigestDay = day;
  const d = digest(state.period, state.month, now);
  if (await sendEmail(state.env, d.subject, d.html, d.text)) state.period = fresh();
}

/** Starts the hourly check for the daily summary (once; does nothing without an email set up). */
export function startUsageMonitor(env: SubmissionEnv) {
  state.env = env;
  if (state.timer || !env.RESEND_API_KEY || !env.ADMIN_EMAIL) return;
  // The first summary comes the next morning, not at start-up (deploys would send one each time).
  state.lastDigestDay = new Date().toISOString().slice(0, 10);
  state.timer = setInterval(() => { void maybeDigest(); }, 30 * 60_000);
  state.timer.unref?.();
}

export async function sendEmail(env: SubmissionEnv, subject: string, html: string, text: string): Promise<boolean> {
  const to = (env.ADMIN_EMAIL || '').split(',').map(s => s.trim()).filter(s => /^[^@\s]+@[^@\s]+$/.test(s));
  if (!env.RESEND_API_KEY || !to.length) return false;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM || 'Munditrails <onboarding@resend.dev>', to, subject, html, text }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) console.warn('[usage] email failed', res.status, (await res.text()).slice(0, 200));
    else recordEvent('email');
    return res.ok;
  } catch (err) {
    console.warn('[usage] email failed', String(err));
    return false;
  }
}

const esc = (s: string) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
