// The MundiTrails logo: four landscape themes that rotate daily (alpine, autumn, desert, jungle),
// or one the traveller keeps fixed in Settings. Files live in public/brand/{theme}/.
import { useSettings } from './settings';

export const BRAND_THEMES = ['alpine', 'autumn', 'desert', 'jungle'] as const;
export type BrandTheme = typeof BRAND_THEMES[number];
export type BrandChoice = 'auto' | BrandTheme;

export const BRAND_LABELS: Record<BrandChoice, string> = {
  auto: 'Change every day', alpine: 'Alpine', autumn: 'Autumn forest', desert: 'Desert', jungle: 'Jungle',
};

const EPOCH = Date.UTC(2026, 0, 1);

/** The theme for a day: the pinned one, else the daily rotation (by UTC date). */
export function currentBrandTheme(pinned?: string | null, now = new Date()): BrandTheme {
  if (pinned && (BRAND_THEMES as readonly string[]).includes(pinned)) return pinned as BrandTheme;
  const day = Math.floor((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - EPOCH) / 86400000);
  return BRAND_THEMES[((day % 4) + 4) % 4];
}

/** The 46 px header wordmark, for a dark or light background. */
export const logoSrc = (theme: BrandTheme, dark: boolean, scale: 1 | 2 = 1) =>
  `/brand/${theme}/MundiTrails_${dark ? 'on-dark' : 'on-light'}_header@${scale}x.png`;

export function useBrandTheme(): BrandTheme {
  const { settings } = useSettings();
  return currentBrandTheme(settings.brandTheme);
}

/** Point the tab and home-screen icons at the theme (the static files in index.html are alpine). */
export function applyBrandIcons(theme: BrandTheme, doc: Document = document) {
  const set = (selector: string, href: string) => doc.querySelectorAll<HTMLLinkElement>(selector).forEach(l => { l.href = href; });
  set('link[rel="icon"]', `/brand/${theme}/favicon-32.png`);
  set('link[rel="apple-touch-icon"]', `/brand/${theme}/apple-touch-icon-180.png`);
}
