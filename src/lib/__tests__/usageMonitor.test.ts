import { describe, it, expect } from 'vitest';
import { beacon, digest, isQuotaError } from '../../../server/usageMonitor';

describe('usage monitor', () => {
  it('tells quota and billing refusals from passing faults', () => {
    expect(isQuotaError('429 RESOURCE_EXHAUSTED: Quota exceeded for metric generate_content_free_tier_requests')).toBe(true);
    expect(isQuotaError('Your credit balance is too low to access the Anthropic API')).toBe(true);
    expect(isQuotaError('503 UNAVAILABLE: The model is overloaded')).toBe(false);
    expect(isQuotaError('fetch failed')).toBe(false);
  });

  it('daily summary: quiet when within the free plans, warns when not', () => {
    const now = new Date('2026-12-28T07:30:00Z');
    const quiet = digest({ since: '2026-12-27T07:30:00Z', ai: { 'gemini-x': { calls: 40, failed: 1, quota: 0 } }, events: { plan: 30, 'map-route': 200 } }, { mapLoads: 3000, since: '2026-12-01T00:00:00Z' }, now);
    expect(quiet.subject).toContain('all within the free plans');
    expect(quiet.text).toContain('AI calls: 40');
    expect(quiet.text).toContain('Trip plans: 30');
    const busy = digest({ since: '2026-12-27T07:30:00Z', ai: { 'gemini-x': { calls: 90, failed: 20, quota: 18 } }, events: { 'map-route': 4000 } }, { mapLoads: 60000, since: '2026-12-01T00:00:00Z' }, now);
    expect(busy.subject).toContain('2 thing(s) to check');
    expect(busy.text).toContain('quota or billing');
    expect(busy.text).toContain('MapTiler');
  });

  it('browser reports: known kinds only, capped per address', () => {
    expect(beacon('something-else', '1.2.3.4')).toBe(false);
    let ok = 0;
    for (let i = 0; i < 320; i++) if (beacon('map-route', '9.9.9.9')) ok++;
    expect(ok).toBe(300);
  });
});
