import { describe, it, expect } from 'vitest';
import { currentBrandTheme, logoSrc, applyBrandIcons } from '../brand';

describe('brand theme', () => {
  it('rotates daily from 1 Jan 2026 in the order alpine, autumn, desert, jungle', () => {
    expect(currentBrandTheme(null, new Date('2026-01-01T12:00:00Z'))).toBe('alpine');
    expect(currentBrandTheme(null, new Date('2026-01-02T00:30:00Z'))).toBe('autumn');
    expect(currentBrandTheme(null, new Date('2026-01-03T23:59:00Z'))).toBe('desert');
    expect(currentBrandTheme(null, new Date('2026-01-04T08:00:00Z'))).toBe('jungle');
    expect(currentBrandTheme(null, new Date('2026-01-05T08:00:00Z'))).toBe('alpine');
    expect(currentBrandTheme(null, new Date('2025-12-31T08:00:00Z'))).toBe('jungle');
  });
  it('keeps a pinned theme, and ignores auto or unknown values', () => {
    const d = new Date('2026-01-02T00:30:00Z');
    expect(currentBrandTheme('desert', d)).toBe('desert');
    expect(currentBrandTheme('auto', d)).toBe('autumn');
    expect(currentBrandTheme('neon', d)).toBe('autumn');
  });
  it('builds logo paths and swaps the page icons', () => {
    expect(logoSrc('jungle', true, 2)).toBe('/brand/jungle/MundiTrails_on-dark_header@2x.png');
    const links = [{ rel: 'icon', href: '/x.png' }, { rel: 'apple-touch-icon', href: '/y.png' }];
    const doc = { querySelectorAll: (sel: string) => links.filter(l => sel.includes(`"${l.rel}"`)) } as unknown as Document;
    applyBrandIcons('autumn', doc);
    expect(links.map(l => l.href)).toEqual(['/brand/autumn/favicon-32.png', '/brand/autumn/apple-touch-icon-180.png']);
  });
});
