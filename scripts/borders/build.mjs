// Builds the data behind "Borders and papers" (public/borders/):
//  - visa/<PASSPORT>.json: the visa rule for every destination for one passport, from the Passport Index Data
//    (github.com/imorte/passport-index-data, MIT licence, from passportindex.org). One small file per passport, so the
//    app loads only the traveller's own.
//  - driving.json: per country, what UK travel advice (gov.uk, Open Government Licence v3.0) says about driving there:
//    which international driving permit (1949 or 1968 convention), a Green Card from your insurer, a Carnet de Passages
//    or a temporary import permit, and how long a passport must be valid. The advice is written for UK travellers;
//    the app says so and links to the page.
//  - src/lib/countryCodes.ts: ISO numeric → two-letter codes, to match the country borders (world-atlas) to these files.
// Run: NODE_USE_ENV_PROXY=1 node scripts/borders/build.mjs   (also weekly in .github/workflows/safety.yml)
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const iso = require('i18n-iso-countries');
const OUT = new URL('../../public/borders/', import.meta.url);
const VISA_URL = 'https://raw.githubusercontent.com/imorte/passport-index-data/main/passport-index.json';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const UA = { 'User-Agent': 'Munditrails/1.0 (borders data builder)' };

async function getJson(url, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: UA });
      if (res.ok) return await res.json();
      if (res.status === 404) return null;
    } catch { /* retry */ }
    await sleep(2000 * (i + 1));
  }
  throw new Error(`Failed: ${url}`);
}

// ---- Visa rules ----
const CODE = { 'visa free': 'f', 'visa on arrival': 'a', eta: 't', 'e-visa': 'e', 'visa required': 'v', 'no admission': 'x' };

async function visas(updated, passports) {
  const all = await getJson(VISA_URL);
  // The dataset's own date ("Last updated: **23 December 2026**" in its README), else today.
  const readme = await fetch(VISA_URL.replace('passport-index.json', 'README.md'), { headers: UA }).then(r => r.text()).catch(() => '');
  const when = readme.match(/Last updated:\s*\*\*([^*]+)\*\*/)?.[1];
  if (when && !Number.isNaN(Date.parse(`${when} UTC`))) updated = new Date(Date.parse(`${when} UTC`)).toISOString().slice(0, 10);
  mkdirSync(new URL('visa/', OUT), { recursive: true });
  let n = 0;
  for (const [passport, dests] of Object.entries(all)) {
    if (!/^[A-Z]{2}$/.test(passport)) continue;
    const to = {};
    for (const [dest, v] of Object.entries(dests)) {
      const c = CODE[v.status];
      if (c) to[dest] = c + (v.days ? v.days : '');
    }
    writeFileSync(new URL(`visa/${passport}.json`, OUT), JSON.stringify({ passport, updated, to }));
    passports.push(passport);
    n++;
  }
  console.log(`visa: ${n} passports`);
}

// ---- UK travel advice: driving and entry ----
const NAME_FIX = {
  'The Gambia': 'GM', 'Myanmar (Burma)': 'MM', 'Democratic Republic of the Congo': 'CD', 'Congo': 'CG', 'Ivory Coast': 'CI',
  'Kosovo': 'XK', 'Palestinian Territories': 'PS', 'St Kitts and Nevis': 'KN', 'St Lucia': 'LC', 'St Vincent and the Grenadines': 'VC',
  'St Maarten': 'SX', 'St Martin and St Barthélemy': 'MF', 'St Pierre & Miquelon': 'PM', 'St Helena, Ascension and Tristan da Cunha': 'SH',
  'Cook Islands, Tokelau and Niue': 'CK', 'Pitcairn Island': 'PN', 'South Korea': 'KR', 'North Korea': 'KP', 'USA': 'US',
  'Federated States of Micronesia': 'FM', 'Cape Verde': 'CV', 'Eswatini': 'SZ', 'Timor-Leste': 'TL', 'Macao': 'MO', 'Laos': 'LA',
  'Russia': 'RU', 'Syria': 'SY', 'Iran': 'IR', 'Vietnam': 'VN', 'Moldova': 'MD', 'Tanzania': 'TZ', 'Venezuela': 'VE', 'Bolivia': 'BO',
  'Taiwan': 'TW', 'Brunei': 'BN', 'Czechia': 'CZ', 'Turkey': 'TR', 'North Macedonia': 'MK', 'Vatican City': 'VA', 'Bonaire/St Eustatius/Saba': 'BQ',
  'Curaçao': 'CW', 'Aruba': 'AW', 'Hong Kong': 'HK', 'South Sudan': 'SS', 'British Indian Ocean Territory': 'IO', 'Turks and Caicos Islands': 'TC',
  'São Tomé and Principe': 'ST', 'Réunion': 'RE', 'British Virgin Islands': 'VG', 'Falkland Islands': 'FK', 'South Georgia and the South Sandwich Islands': 'GS', 'Wallis and Futuna': 'WF',
};
const toA2 = name => NAME_FIX[name] || iso.getAlpha2Code(name, 'en') || null;

const strip = html => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, '’').replace(/\s+/g, ' ').trim();
/** The sentence around a match, cut to about `max` characters. */
function sentence(text, re, max = 260) {
  const m = re.exec(text);
  if (!m) return '';
  // From the start of the sentence (or a heading's end), cut at a word boundary with "…" when it runs long.
  let start = Math.max(text.lastIndexOf('. ', m.index), text.lastIndexOf('? ', m.index)) + 2;
  if (start < 2) start = 0;
  let lead = '';
  if (m.index - start > 160) { start = text.indexOf(' ', m.index - 120) + 1; lead = '…'; }
  let end = text.indexOf('. ', m.index + m[0].length);
  end = end < 0 ? text.length : end + 1;
  let s = text.slice(start, end).trim().replace(/^(Passport validity requirements|Checking your passport)\s+/i, '');
  if (s.length > max) s = `${s.slice(0, s.lastIndexOf(' ', max - 1)).trim()}…`;
  return lead + s;
}

/** The "Road travel" part of the safety page (from its heading to the next heading). */
function roadSection(html) {
  const parts = String(html || '').split(/<h[23][^>]*>/i);
  const hit = parts.find(p => /^\s*(road travel|driving)/i.test(strip(p.split(/<\/h[23]>/i)[0] || '')));
  return hit ? strip(hit) : '';
}

async function driving(updated) {
  const countries = JSON.parse(readFileSync(new URL('../../server/safety-countries.json', import.meta.url), 'utf8'));
  const out = {};
  for (const c of countries) {
    const code = toA2(c.name);
    if (!code) { console.warn('  no code for', c.name); continue; }
    const j = await getJson(`https://www.gov.uk/api/content/foreign-travel-advice/${c.slug}`).catch(() => null);
    await sleep(250);
    if (!j) continue;
    const parts = j.details?.parts || [];
    const body = slug => parts.find(p => p.slug === slug)?.body || '';
    const road = roadSection(body('safety-and-security'));
    const entry = strip(body('entry-requirements'));
    const all = strip(parts.map(p => p.body).join(' '));
    const idps = new Set([...road.matchAll(/(1926|1949|1968) version of the international driving permit/gi)].map(m => m[1]));
    out[code] = {
      name: c.name,
      url: `https://www.gov.uk/foreign-travel-advice/${c.slug}`,
      idp: idps.size ? [...idps].sort().join('+') : null,
      greenCard: /green card/i.test(road) ? sentence(road, /green card/i) : '',
      carnet: /carnet/i.test(all) ? sentence(all, /carnet/i) : '',
      temporaryImport: /temporary (?:import|admission)/i.test(all) ? sentence(all, /temporary (?:import|admission)/i) : '',
      passport: sentence(entry, /(?:To enter|For entry into)[^.]{0,80}?passport must/i) || sentence(entry, /passport must (?:be valid|have)/i),
      ukLicence: sentence(road, /You can (?:use|drive (?:in [A-Z][\w ]+ )?(?:using|with)) (?:a |your )?UK (?:photocard )?driving licence/i),
      updated: j.public_updated_at || '',
    };
  }
  writeFileSync(new URL('driving.json', OUT), JSON.stringify({
    updated, source: 'UK FCDO travel advice (gov.uk), Open Government Licence v3.0', countries: out,
  }));
  console.log(`driving: ${Object.keys(out).length} countries`);
}

// ---- ISO numeric → alpha-2, for the border shapes ----
function codes(passports) {
  const atlas = require('world-atlas/countries-50m.json');
  const map = {};
  for (const g of atlas.objects.countries.geometries) {
    const a2 = g.id ? iso.numericToAlpha2(g.id) : ({ Kosovo: 'XK', 'N. Cyprus': 'CY', Somaliland: 'SO' })[g.properties.name];
    if (a2) map[g.id || g.properties.name] = a2;
  }
  writeFileSync(new URL('../../src/lib/countryCodes.ts', import.meta.url),
    `// Generated by scripts/borders/build.mjs: world-atlas country ids (ISO numeric, or the name where it has none) → ISO two-letter codes.\nexport const COUNTRY_CODE: Record<string, string> = ${JSON.stringify(map)};\n\n/** Passports with visa data (public/borders/visa/<code>.json). */\nexport const PASSPORTS: string[] = ${JSON.stringify(passports.sort())};\n`);
  console.log(`codes: ${Object.keys(map).length}`);
}

const updated = new Date().toISOString().slice(0, 10);
mkdirSync(OUT, { recursive: true });
const passports = [];
await visas(updated, passports);
codes(passports);
if (!process.argv.includes('--visa-only')) await driving(updated);
