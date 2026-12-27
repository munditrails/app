import { describe, it, expect } from 'vitest';
import { check } from '../../../scripts/evals/check.mjs';
import fs from 'fs';
import path from 'path';

const plan = { origin: 'Évora, Portugal', destination: 'Évora, Portugal', travelMode: 'DRIVING', vehicle: 'motorcycle', days: 4, dailyKm: 0, route: [{ place: 'Mértola, Portugal', overnight: true }, { place: 'Monsaraz', overnight: false }], lodging: 'hotel', reply: 'Uma volta pelo Alentejo com estradas tranquilas e muito calor em agosto.' };

describe('planner eval checks', () => {
  it('passes a matching plan (accents ignored)', () => {
    expect(check(plan, { travelMode: 'DRIVING', origin: 'evora', loop: true, routeMin: 2, overnight: ['mertola'], replyLang: 'pt' })).toEqual([]);
  });
  it('reports what is wrong', () => {
    const f = check(plan, { travelMode: 'BICYCLING', days: 3, routeNot: ['monsaraz'], vehicle: 'car' });
    expect(f).toHaveLength(4);
  });
  it('alternatives and anchored patterns', () => {
    expect(check(plan, { route: ['beja|mertola'], notOrigin: '^portugal$' })).toEqual([]);
  });
  it('the case file is valid', () => {
    const cases = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../scripts/evals/planner-cases.json'), 'utf8'));
    expect(cases.length).toBeGreaterThanOrEqual(50);
    expect(new Set(cases.map((c: { id: string }) => c.id)).size).toBe(cases.length);
    for (const c of cases) expect(c.prompt && c.expect).toBeTruthy();
  });
});
