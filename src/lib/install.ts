// Installing the web app on a phone (Android: the browser's install prompt; iPhone: Share → Add to Home Screen).
import { useEffect, useState } from 'react';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(l => l());

/** Offline support and installability; only in the built app (the dev server changes files all the time). */
export function registerServiceWorker() {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e as InstallPromptEvent; notify(); });
  window.addEventListener('appinstalled', () => { deferred = null; notify(); });
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
  watchForUpdates();
}

/** The built app's main script in a page's HTML (/assets/index-<hash>.js): a new one means a new version. */
export function mainScript(html: string): string | null {
  return html.match(/\/assets\/index-[\w-]+\.js/)?.[0] || null;
}

/** A tab left open keeps the old version: every 15 minutes, and when the tab comes back to the front, look for a new
 *  one and offer to reload (never reloads by itself: they may be typing). */
function watchForUpdates() {
  const mine = mainScript(document.documentElement.innerHTML);
  if (!mine) return;
  let last = 0, shown = false;
  const check = async () => {
    if (shown || Date.now() - last < 60_000) return;
    last = Date.now();
    try {
      const html = await (await fetch('/', { cache: 'no-store' })).text();
      const live = mainScript(html);
      if (live && live !== mine) { shown = true; showUpdateBar(); }
    } catch { /* offline: try later */ }
  };
  setInterval(check, 15 * 60_000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void check(); });
}

function showUpdateBar() {
  let lang = 'en';
  try { lang = JSON.parse(localStorage.getItem('munditrails.settings') || '{}').language || navigator.language || 'en'; } catch { /* default */ }
  const pt = /^pt/i.test(lang);
  const bar = document.createElement('div');
  bar.setAttribute('role', 'status');
  bar.style.cssText = 'position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:9999;display:flex;gap:10px;align-items:center;'
    + 'background:#064e3b;color:#fff;padding:8px 12px;border-radius:8px;font:600 13px system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.25)';
  bar.textContent = pt ? 'Há uma nova versão do Munditrails.' : 'A new version of Munditrails is ready.';
  const reload = document.createElement('button');
  reload.textContent = pt ? 'Recarregar' : 'Reload';
  reload.style.cssText = 'background:#fff;color:#064e3b;border:0;border-radius:6px;padding:4px 10px;font:700 12px system-ui,sans-serif;cursor:pointer';
  reload.onclick = () => location.reload();
  const close = document.createElement('button');
  close.textContent = '✕';
  close.setAttribute('aria-label', pt ? 'Fechar' : 'Close');
  close.style.cssText = 'background:none;color:#fff;border:0;cursor:pointer;font-size:13px';
  close.onclick = () => bar.remove();
  bar.append(reload, close);
  document.body.appendChild(bar);
}

/** Running as an installed app (home-screen icon), not in a browser tab. */
export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;
}

/** iPhone/iPad Safari: no install prompt, the user adds it from the Share menu. */
export function isIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export type InstallWay = 'installed' | 'prompt' | 'ios' | 'none';

/** How this device can install the app right now. */
export function useInstall(): { way: InstallWay; install: () => Promise<void> } {
  const [, setTick] = useState(0);
  useEffect(() => { const l = () => setTick(n => n + 1); listeners.add(l); return () => { listeners.delete(l); }; }, []);
  const way: InstallWay = isStandalone() ? 'installed' : deferred ? 'prompt' : isIos() ? 'ios' : 'none';
  const install = async () => {
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice.catch(() => null);
    deferred = null;
    notify();
  };
  return { way, install };
}
