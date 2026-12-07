// The app was called Adventure Planner: its browser storage keys were "adventure-planner.*". On the first visit after
// the rename, each one is moved to "munditrails.*", so travellers keep their settings, profile and choices.
// Imported first in index.tsx, before any module reads its key.
const OLD = 'adventure-planner.';
const NEW = 'munditrails.';
try {
  if (typeof localStorage !== 'undefined') {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k?.startsWith(OLD)) keys.push(k); }
    for (const k of keys) {
      const target = NEW + k.slice(OLD.length);
      const value = localStorage.getItem(k);
      if (value !== null && localStorage.getItem(target) === null) localStorage.setItem(target, value);
      localStorage.removeItem(k);
    }
  }
} catch { /* storage blocked (private mode): nothing to move */ }
export {};
