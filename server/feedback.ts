// Feedback (the "Feedback" button, for everyone): the AI reads it first (what kind, how serious, a summary for the
// developer, a reply to the person), then it is emailed to the admin with the screenshots attached (RESEND_API_KEY and
// ADMIN_EMAIL, as for journeys to review) and, if FEEDBACK_GITHUB_TOKEN is set, also becomes an issue in a PRIVATE
// GitHub repository (FEEDBACK_REPO, default munditrails/feedback) that the daily review reads.
//   POST /api/feedback   { kind, text, context, images? (up to 3) }   (anyone; visitors have a smaller daily limit)
// Spam (as the AI reads it) only goes to the server log.
import type { Caller } from './auth';

export interface FeedbackEnv {
  FEEDBACK_GITHUB_TOKEN?: string;
  /** owner/name of the private repository for feedback (default munditrails/feedback). */
  FEEDBACK_REPO?: string;
}
export interface FeedbackMailEnv extends FeedbackEnv { RESEND_API_KEY?: string; ADMIN_EMAIL?: string; EMAIL_FROM?: string }

export const FEEDBACK_KINDS = ['bug', 'plan', 'idea', 'other'] as const;
export type FeedbackKind = typeof FEEDBACK_KINDS[number];
const KIND_LABELS: Record<FeedbackKind, string> = { bug: "Something's wrong", plan: 'Trip plan was off', idea: 'Idea', other: 'Other' };

export interface FeedbackInput {
  kind: FeedbackKind;
  text: string;
  context: Record<string, unknown>;
  /** Screenshots, data:image/…;base64,… (up to 3, ~2 MB each). */
  images: string[];
}

/** The AI's first reading of a piece of feedback. */
export interface Triage {
  category: 'bug' | 'plan' | 'idea' | 'question' | 'praise' | 'spam';
  severity: 'low' | 'medium' | 'high';
  area: string;
  summary: string;
  steps: string;
  reply: string;
}

/** The request body, checked and trimmed (null when there is nothing to send). */
export function readFeedback(body: Record<string, unknown>): FeedbackInput | null {
  const text = String(body.text || '').trim().slice(0, 5000);
  if (!text) return null;
  const kind = (FEEDBACK_KINDS as readonly string[]).includes(String(body.kind)) ? body.kind as FeedbackKind : 'other';
  const context = body.context && typeof body.context === 'object' ? body.context as Record<string, unknown> : {};
  const okImage = (v: unknown): v is string => typeof v === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length < 2_800_000;
  const images = [...(Array.isArray(body.images) ? body.images : []), body.image].filter(okImage).slice(0, 3);
  return { kind, text, context, images };
}

export function buildTriagePrompt(f: FeedbackInput, language: string): string {
  const { trip, ...where } = f.context;
  return `You are the first reader of feedback sent from Munditrails, a trip planner for overland travel (motorcycle, bike,
hiking, 4x4): an AI chat plans routes with daily stops on a map; there are also a budget, documents, a "Ride" mode for
the road, and "Mappa Mundi", a map of historic journeys. The person chose the kind "${f.kind}" and wrote:
---
${f.text.slice(0, 5000)}
---
Where they were: ${JSON.stringify(where).slice(0, 1500)}
${trip ? `Their trip: ${JSON.stringify(trip).slice(0, 3000)}` : ''}
${f.images.length ? `${f.images.length} screenshot(s) attached: read them (which screen, what looks wrong).` : 'No screenshot.'}

Answer with:
- category: "bug" (something broken or wrong on screen), "plan" (a planned route, days, places or advice was off),
  "idea" (a wish or suggestion), "question" (how to do something), "praise", or "spam" (ads, nonsense, abuse, an empty test).
- severity: "high" (they can't plan or use the app, data lost, wrong or unsafe advice), "medium" (a feature misbehaves
  but there is a way round), "low" (cosmetic, wording, a small wish).
- area: one or two words for the part of the app (e.g. "planner chat", "route map", "budget", "ride mode", "mappa mundi",
  "login", "phone layout").
- summary: 1-2 sentences in English for the developer: what is wrong or wanted, with the concrete details (places, screen).
- steps: how to reproduce it, from their words and the screenshots, in English ("" if it's not a bug or plan problem).
- reply: 1-3 friendly sentences to the person, in ${language || 'the language they wrote in'}: thank them and say it
  reached the team. If it's a question about using the app and the answer is clear from the description above, answer it
  briefly. Never promise a fix or a date. For spam, an empty string.`;
}

export const triageJsonSchema = {
  type: 'object',
  properties: {
    category: { type: 'string', enum: ['bug', 'plan', 'idea', 'question', 'praise', 'spam'] },
    severity: { type: 'string', enum: ['low', 'medium', 'high'] },
    area: { type: 'string' },
    summary: { type: 'string' },
    steps: { type: 'string' },
    reply: { type: 'string' },
  },
  required: ['category', 'severity', 'area', 'summary', 'steps', 'reply'],
  additionalProperties: false,
};

/** The AI's answer, checked (unknown values fall back to the person's own choice). */
export function readTriage(raw: any, f: FeedbackInput): Triage {
  const cats = ['bug', 'plan', 'idea', 'question', 'praise', 'spam'] as const;
  const pick = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? v as T : fallback);
  return {
    category: pick(raw?.category, cats, pick(f.kind, cats, 'bug')),
    severity: pick(raw?.severity, ['low', 'medium', 'high'] as const, 'medium'),
    area: String(raw?.area || '').slice(0, 40),
    summary: String(raw?.summary || '').slice(0, 600),
    steps: String(raw?.steps || '').slice(0, 1000),
    reply: String(raw?.reply || '').slice(0, 600),
  };
}

const fence = (v: unknown) => '```json\n' + JSON.stringify(v, null, 2).slice(0, 6000).replace(/```/g, "'''") + '\n```';

/** The issue: a short title, the AI's reading, the person's words, then the context for analysis. */
export function issueFor(f: FeedbackInput, who: { email?: string; uid: string; plan: string }, imageUrls: string[] = [], triage?: Triage) {
  const first = (triage?.summary || f.text).split('\n')[0].slice(0, 80);
  const { trip, ...where } = f.context;
  const kind = triage?.category || f.kind;
  const body = [
    `**${KIND_LABELS[f.kind]}** · from ${who.email || 'a visitor'} (${who.plan}) · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    '',
    ...(triage ? ['### First reading (AI)', `**${triage.category}** · ${triage.severity} · ${triage.area}`, '', triage.summary, ...(triage.steps ? ['', `Steps: ${triage.steps}`] : []), '', '### Their words'] : []),
    f.text.split('\n').map(l => `> ${l}`).join('\n'),
    '',
    ...imageUrls.flatMap(u => [`![screenshot](${u})`, '']),
    '### Where',
    fence(where),
    ...(trip ? ['### Their trip', fence(trip)] : []),
    '',
    '<sub>Sent with the Feedback button. Status labels: new → triaged → yes / no → done.</sub>',
  ].join('\n');
  return { title: `[${kind}] ${first}`, body, labels: ['feedback', 'new', kind, ...(triage ? [triage.severity] : [])] };
}

const esc = (v: string) => v.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** The email to the admin: the AI's reading, their words, where they were; screenshots attached. */
export function feedbackEmail(f: FeedbackInput, who: { email?: string; plan: string }, triage?: Triage) {
  const { trip, ...where } = f.context;
  const kind = triage?.category || f.kind;
  const subject = `Feedback [${kind}${triage ? ` · ${triage.severity}` : ''}]: ${(triage?.summary || f.text).split('\n')[0].slice(0, 90)}`;
  const colour = { high: '#b91c1c', medium: '#b45309', low: '#15803d' }[triage?.severity || 'medium'];
  const html = `<div style="font-family:system-ui,sans-serif;max-width:640px">
${triage ? `<p style="margin:0 0 8px"><b style="color:${colour}">${esc(triage.severity)}</b> · ${esc(triage.category)} · ${esc(triage.area)}</p>
<p style="margin:0 0 8px">${esc(triage.summary)}</p>${triage.steps ? `<p style="margin:0 0 8px;color:#555"><b>Steps:</b> ${esc(triage.steps)}</p>` : ''}` : '<p>(No AI reading: the AI was unavailable.)</p>'}
<p style="margin:12px 0 4px;color:#555">From ${esc(who.email || 'a visitor')} (${esc(who.plan)}), who wrote:</p>
<blockquote style="margin:0;padding:8px 12px;border-left:3px solid #047857;background:#f6f6f0;white-space:pre-wrap">${esc(f.text)}</blockquote>
${triage?.reply ? `<p style="color:#555"><b>Reply shown to them:</b> ${esc(triage.reply)}</p>` : ''}
<p style="color:#555">${f.images.length} screenshot(s) attached.</p>
<pre style="font-size:11px;background:#f4f4f4;padding:8px;white-space:pre-wrap">${esc(JSON.stringify(where, null, 1).slice(0, 2000))}${trip ? `\n\nTrip: ${esc(JSON.stringify(trip).slice(0, 3000))}` : ''}</pre></div>`;
  const text = `${triage ? `${triage.severity} · ${triage.category} · ${triage.area}\n${triage.summary}\n${triage.steps ? `Steps: ${triage.steps}\n` : ''}\n` : ''}From ${who.email || 'a visitor'} (${who.plan}):\n${f.text}\n\n${JSON.stringify(where)}`;
  const attachments = f.images.map((img, i) => {
    const [, ext, content] = img.match(/^data:image\/(\w+);base64,(.+)$/) || [];
    return { filename: `screenshot-${i + 1}.${ext === 'jpeg' ? 'jpg' : ext}`, content };
  });
  return { subject, html, text, attachments };
}

async function emailFeedback(env: FeedbackMailEnv, f: FeedbackInput, who: { email?: string; plan: string }, triage?: Triage): Promise<boolean> {
  const to = (env.ADMIN_EMAIL || '').split(',').map(v => v.trim()).filter(v => /^[^@\s]+@[^@\s]+$/.test(v));
  if (!env.RESEND_API_KEY || !to.length) return false;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM || 'Munditrails <onboarding@resend.dev>', to, ...feedbackEmail(f, who, triage), ...(who.email ? { reply_to: who.email } : {}) }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) console.warn('[feedback] email failed', res.status, (await res.text()).slice(0, 200));
    return res.ok;
  } catch (err) {
    console.warn('[feedback] email failed', String(err));
    return false;
  }
}

async function gh(env: FeedbackEnv, path: string, method: string, payload: unknown) {
  const res = await fetch(`https://api.github.com/repos/${env.FEEDBACK_REPO || 'munditrails/feedback'}${path}`, {
    method,
    headers: { Authorization: `Bearer ${env.FEEDBACK_GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json', 'User-Agent': 'Munditrails/1.0' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`GitHub ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

/** Opens the issue (saving the screenshots in the repository first). */
async function openIssue(env: FeedbackEnv, f: FeedbackInput, who: { email?: string; uid: string; plan: string }, triage?: Triage): Promise<number> {
  const urls: string[] = [];
  for (const img of f.images) {
    const [, ext, data] = img.match(/^data:image\/(\w+);base64,(.+)$/) || [];
    const name = `screenshots/${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 10)}.${ext === 'jpeg' ? 'jpg' : ext}`;
    try {
      const saved = await gh(env, `/contents/${name}`, 'PUT', { message: 'Screenshot for feedback', content: data });
      if (saved?.content?.html_url) urls.push(`${saved.content.html_url}?raw=true`);
    } catch (err) { console.warn('[feedback] screenshot not saved:', String(err)); }
  }
  const issue = await gh(env, '/issues', 'POST', issueFor(f, who, urls, triage));
  return issue.number as number;
}

/** Sends it on: email to the admin and, if set up, an issue. `sent` is false when neither worked (it's in the log). */
export async function sendFeedback(env: FeedbackMailEnv, f: FeedbackInput, caller: Caller | null, plan: string, triage?: Triage): Promise<{ sent: boolean; issue?: number }> {
  const who = { email: caller?.email, uid: caller?.uid || 'visitor', plan };
  console.log(`[feedback] ${triage ? `${triage.category}/${triage.severity} ` : ''}from ${caller ? 'a user' : 'a visitor'}: ${(triage?.summary || f.text).slice(0, 300)}`);
  // Spam goes no further than the log.
  if (triage?.category === 'spam') return { sent: true };
  const [emailed, issue] = await Promise.all([
    emailFeedback(env, f, who, triage),
    env.FEEDBACK_GITHUB_TOKEN ? openIssue(env, f, who, triage).catch(err => { console.warn('[feedback] issue failed:', String(err)); return undefined; }) : Promise.resolve(undefined),
  ]);
  return { sent: emailed || issue !== undefined, issue };
}
