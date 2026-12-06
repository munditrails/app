// Feedback from testers (the "Feedback" button): each one becomes an issue in a PRIVATE GitHub repository
// (FEEDBACK_REPO, default munditrails/feedback), labelled by kind, with where the tester was and their trip. A screenshot,
// if attached, is saved in that repository and shown in the issue. Claude reads these issues every day, proposes
// changes and reports to the owner with yes/no options.
//   POST /api/feedback   { kind, text, context, image? }   (logged-in users only)
// Needs FEEDBACK_GITHUB_TOKEN: a fine-grained GitHub token for that repository only, with Issues and Contents
// read/write. Without it, feedback is written to the server log and the app says it couldn't be sent.
import type { Caller } from './auth';

export interface FeedbackEnv {
  FEEDBACK_GITHUB_TOKEN?: string;
  /** owner/name of the private repository for feedback (default munditrails/feedback). */
  FEEDBACK_REPO?: string;
}

export const FEEDBACK_KINDS = ['bug', 'plan', 'idea', 'other'] as const;
export type FeedbackKind = typeof FEEDBACK_KINDS[number];
const KIND_LABELS: Record<FeedbackKind, string> = { bug: "Something's wrong", plan: 'Trip plan was off', idea: 'Idea', other: 'Other' };

export interface FeedbackInput {
  kind: FeedbackKind;
  text: string;
  context: Record<string, unknown>;
  /** data:image/png;base64,… (optional, up to ~2 MB). */
  image?: string;
}

/** The request body, checked and trimmed (null when there is nothing to send). */
export function readFeedback(body: Record<string, unknown>): FeedbackInput | null {
  const text = String(body.text || '').trim().slice(0, 5000);
  if (!text) return null;
  const kind = (FEEDBACK_KINDS as readonly string[]).includes(String(body.kind)) ? body.kind as FeedbackKind : 'other';
  const context = body.context && typeof body.context === 'object' ? body.context as Record<string, unknown> : {};
  const image = typeof body.image === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(body.image) && body.image.length < 2_800_000 ? body.image : undefined;
  return { kind, text, context, image };
}

const fence = (v: unknown) => '```json\n' + JSON.stringify(v, null, 2).slice(0, 6000).replace(/```/g, "'''") + '\n```';

/** The issue: a short title, the tester's words, then the context for analysis. */
export function issueFor(f: FeedbackInput, who: { email?: string; uid: string; plan: string }, imageUrl?: string) {
  const first = f.text.split('\n')[0].slice(0, 80);
  const { trip, ...where } = f.context;
  const body = [
    `**${KIND_LABELS[f.kind]}** · from ${who.email || 'a tester'} (${who.plan}) · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    '',
    f.text.split('\n').map(l => `> ${l}`).join('\n'),
    '',
    ...(imageUrl ? [`![screenshot](${imageUrl})`, ''] : []),
    '### Where',
    fence(where),
    ...(trip ? ['### Their trip', fence(trip)] : []),
    '',
    '<sub>Sent with the Feedback button. Status labels: new → triaged → yes / no → done.</sub>',
  ].join('\n');
  return { title: `[${f.kind}] ${first}`, body, labels: ['feedback', 'new', f.kind] };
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

/** Opens the issue (saving the screenshot first). Returns the issue number, or null when feedback isn't set up. */
export async function sendFeedback(env: FeedbackEnv, f: FeedbackInput, caller: Caller, plan: string): Promise<number | null> {
  if (!env.FEEDBACK_GITHUB_TOKEN) {
    console.log(`[feedback] not set up (FEEDBACK_GITHUB_TOKEN); from ${caller.email || caller.uid}: [${f.kind}] ${f.text.slice(0, 500)}`);
    return null;
  }
  let imageUrl: string | undefined;
  if (f.image) {
    const [, ext, data] = f.image.match(/^data:image\/(\w+);base64,(.+)$/) || [];
    const name = `screenshots/${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 10)}.${ext === 'jpeg' ? 'jpg' : ext}`;
    try {
      const saved = await gh(env, `/contents/${name}`, 'PUT', { message: `Screenshot for feedback`, content: data });
      imageUrl = saved?.content?.html_url ? `${saved.content.html_url}?raw=true` : undefined;
    } catch (err) { console.warn('[feedback] screenshot not saved:', String(err)); }
  }
  const issue = await gh(env, '/issues', 'POST', issueFor(f, { email: caller.email, uid: caller.uid, plan }, imageUrl));
  return issue.number as number;
}
