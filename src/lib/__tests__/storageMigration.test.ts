import { describe, it, expect, vi, beforeEach } from 'vitest';

function fakeStorage(init: Record<string, string>) {
  const m = new Map(Object.entries(init));
  return { get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null, getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); }, dump: () => Object.fromEntries(m) };
}

describe('moving the old adventure-planner.* storage keys to munditrails.*', () => {
  beforeEach(() => { vi.resetModules(); });
  it('moves each old key once and keeps a newer value', async () => {
    const s = fakeStorage({ 'adventure-planner.settings': '{"units":"imperial"}', 'adventure-planner.profile': 'old', 'munditrails.profile': 'new', other: 'x' });
    vi.stubGlobal('localStorage', s);
    await import('../storageMigration');
    expect(s.dump()).toEqual({ 'munditrails.settings': '{"units":"imperial"}', 'munditrails.profile': 'new', other: 'x' });
    vi.unstubAllGlobals();
  });
});
