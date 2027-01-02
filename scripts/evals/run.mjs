// Planner eval: sends each request in planner-cases.json to the planner (/api/plan) and checks what the AI understood
// (mode, vehicle, start and end, days, places, style, reply language and caution). Writes results/latest.json and
// results/latest.md. Run against a local dev server (npm run dev, with an AI key) or a deployed one:
//   node scripts/evals/run.mjs [baseUrl] [--only id1,id2] [--delay 2000]
// Each case is one AI call (counts against the AI quota).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { check, farPlaces } from './check.mjs';

const args = process.argv.slice(2);
const base = (args.find(a => /^https?:/.test(a)) || 'http://localhost:5173').replace(/\/$/, '');
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
const delay = args.includes('--delay') ? Number(args[args.indexOf('--delay') + 1]) : 2000;
const cases = JSON.parse(readFileSync(new URL('./planner-cases.json', import.meta.url), 'utf8')).filter(c => !only || only.includes(c.id));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const results = [];
for (const c of cases) {
  const t0 = Date.now();
  let plan = null, provider = '', error = '';
  try {
    const res = await fetch(`${base}/api/plan`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: c.prompt, history: c.history || [], current: c.current || null, language: c.lang || 'en', timeZone: 'Europe/Lisbon' }),
      signal: AbortSignal.timeout(90_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) error = `${res.status} ${data.error || data.code || ''}`.trim();
    plan = data.plan || null; provider = data.provider || '';
  } catch (err) { error = err instanceof Error ? err.message : String(err); }
  const failed = plan ? check(plan, c.expect) : [`no plan: ${error}`];
  // Real-failure cases: every place must be found near the trip (as the map finds it), not at a namesake far away.
  if (plan && c.expect?.within) failed.push(...await farPlaces(plan, c.expect.within));
  results.push({ id: c.id, prompt: c.prompt, ok: failed.length === 0, failed, provider, ms: Date.now() - t0, plan });
  console.log(`${failed.length ? '✗' : '✓'} ${c.id}${failed.length ? `: ${failed.join('; ')}` : ''}`);
  await sleep(delay);
}

const passed = results.filter(r => r.ok).length;
const out = new URL('./results/', import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL('latest.json', out), JSON.stringify({ at: new Date().toISOString(), base, passed, total: results.length, results }, null, 1));
writeFileSync(new URL('latest.md', out), [
  `# Planner eval: ${passed}/${results.length} passed`, '',
  `Run ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC against ${base.includes('localhost') ? 'a local server' : base}.`, '',
  '| Case | Result | Provider | Seconds |', '|---|---|---|---|',
  ...results.map(r => `| ${r.id} | ${r.ok ? '✓' : `✗ ${r.failed.join('; ').replace(/\|/g, '/')}`} | ${r.provider || '—'} | ${(r.ms / 1000).toFixed(1)} |`),
  '',
].join('\n'));
console.log(`\n${passed}/${results.length} passed`);
