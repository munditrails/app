// Checks one planner answer (the trip the AI understood) against a case's expectations. Returns the failed checks.
// Text checks ignore accents and case; "a|b" means either; a value starting with ^ is a regular expression.
export const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const town = p => norm(String(p || '').split(',')[0]).trim();
const has = (text, want) => {
  const t = norm(text);
  if (String(want).startsWith('^')) return new RegExp(want, 'i').test(t);
  return String(want).split('|').some(w => t.includes(norm(w)));
};
const PT = /\b(de|para|com|nao|uma|voce|os|as|do|da|em|e|que|muito|estrada|viagem|dias)\b/g;
const EN = /\b(the|and|with|for|you|your|this|that|road|trip|days|is|are)\b/g;

export function check(plan, expect) {
  const fail = [];
  const ok = (cond, what) => { if (!cond) fail.push(what); };
  const route = (plan.route || []).map(r => r.place);
  const all = [plan.origin, ...route, plan.destination].join(' | ');
  const e = expect || {};
  if (e.travelMode) ok(plan.travelMode === e.travelMode, `travelMode ${plan.travelMode} ≠ ${e.travelMode}`);
  if (e.vehicle) ok(plan.vehicle === e.vehicle, `vehicle ${plan.vehicle || '—'} ≠ ${e.vehicle}`);
  if (e.origin) ok(has(plan.origin, e.origin), `origin "${plan.origin}" lacks ${e.origin}`);
  if (e.destination) ok(has(plan.destination, e.destination), `destination "${plan.destination}" lacks ${e.destination}`);
  if (e.notOrigin) ok(!has(town(plan.origin), e.notOrigin), `origin "${plan.origin}" should not be ${e.notOrigin}`);
  if (e.notDestination) ok(!has(plan.destination, e.notDestination), `destination "${plan.destination}" should not be ${e.notDestination}`);
  if (e.days != null) ok(plan.days === e.days, `days ${plan.days} ≠ ${e.days}`);
  if (e.daysMin != null) ok(plan.days >= e.daysMin, `days ${plan.days} < ${e.daysMin}`);
  if (e.daysMax != null) ok(plan.days <= e.daysMax, `days ${plan.days} > ${e.daysMax}`);
  if (e.dailyKmMax != null) ok(plan.dailyKm > 0 && plan.dailyKm <= e.dailyKmMax, `dailyKm ${plan.dailyKm} not in (0, ${e.dailyKmMax}]`);
  for (const k of ['lodging', 'party', 'ride', 'budgetStyle', 'maxStayPrice']) if (e[k] != null) ok(plan[k] === e[k], `${k} ${plan[k] ?? '—'} ≠ ${e[k]}`);
  if (e.interests) ok(e.interests.every(i => (plan.interests || []).includes(i)), `interests ${JSON.stringify(plan.interests || [])} lack ${e.interests}`);
  if (e.offroad) ok(plan.offroad === true, 'offroad not set');
  if (e.avoidFerries) ok(plan.avoidFerries === true, 'avoidFerries not set');
  if (e.notAvoidFerries) ok(!plan.avoidFerries, 'avoidFerries set (the trip needs a ferry)');
  if (e.route) for (const r of e.route) ok(has(all, r), `route lacks ${r}`);
  if (e.routeNot) for (const r of e.routeNot) ok(!has(all, r), `route goes through ${r}`);
  if (e.routeMin != null) ok(route.length >= e.routeMin, `route has ${route.length} places < ${e.routeMin}`);
  if (e.overnight) for (const r of e.overnight) ok((plan.route || []).some(x => x.overnight && has(x.place, r)), `no night in ${r}`);
  if (e.loop) ok(town(plan.origin) === town(plan.destination), `not a loop (${plan.origin} → ${plan.destination})`);
  if (e.coast) ok(Boolean(plan.coastFrom && plan.coastTo) || route.length >= 3, 'no coastal stretch');
  if (e.startDate) ok(String(plan.startDate || '').includes(e.startDate), `startDate ${plan.startDate || '—'} lacks ${e.startDate}`);
  if (e.vehicleModel) ok(has(plan.vehicleModel, e.vehicleModel), `vehicleModel "${plan.vehicleModel || ''}" lacks ${e.vehicleModel}`);
  const reply = norm(plan.reply);
  if (e.replyLang === 'pt') ok((reply.match(PT) || []).length > (reply.match(EN) || []).length, 'reply not in Portuguese');
  if (e.replyMin != null) ok(reply.length >= e.replyMin, `reply too short (${reply.length})`);
  if (e.replyHedge) ok(/check|confirm|official|verify|embassy|consulate|change|before you go|e-?visa/.test(reply), 'reply states a rule without saying to check it');
  return fail;
}

// Where the map (Nominatim) finds each place of the plan, as the app would with the names the AI wrote.
const located = new Map();
async function locate(q) {
  if (!located.has(q)) {
    await new Promise(r => setTimeout(r, 1100)); // Nominatim's limit: one request a second
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`, { headers: { 'User-Agent': 'trip-planner-evals/1.0' }, signal: AbortSignal.timeout(20000) }).catch(() => null);
    const hit = res?.ok ? (await res.json())[0] : null;
    located.set(q, hit ? { lat: +hit.lat, lng: +hit.lon } : null);
  }
  return located.get(q);
}
const km = (a, b) => { const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };

/** Places of the plan that the map finds more than `within.km` from `within.near` (or can't find). */
export async function farPlaces(plan, within) {
  const centre = await locate(within.near);
  if (!centre) return [`couldn't find ${within.near}`];
  const fail = [];
  for (const r of plan.route || []) {
    const at = await locate(r.place);
    if (!at) fail.push(`"${r.place}" not found`);
    else if (km(centre, at) > within.km) fail.push(`"${r.place}" found ${Math.round(km(centre, at))} km away`);
  }
  return fail;
}
