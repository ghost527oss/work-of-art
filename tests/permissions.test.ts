// @node: F1.7
import { describe, expect, it } from 'vitest';
import {
  canLoadRepository, loadPermission, MAX_PERMISSIONS_CHARS, PERMISSIONS_KEY, revokePermission, savePermission, type KeyValueStorage,
} from '../src/engine/permissions';

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const writes: Array<[string, string]> = [];
  const removes: string[] = [];
  const storage: KeyValueStorage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { writes.push([k, v]); data.set(k, v); },
    removeItem: (k) => { removes.push(k); data.delete(k); },
  };
  return { storage, writes, removes, data };
}

describe('loadPermission', () => {
  it('unknown with no storage, no saved value, damaged JSON, the wrong shape, an unknown field, or an oversized record', () => {
    expect(loadPermission(undefined)).toEqual({ kind: 'unknown' });
    expect(loadPermission(fakeStorage().storage)).toEqual({ kind: 'unknown' });
    expect(loadPermission(fakeStorage({ [PERMISSIONS_KEY]: '{not json' }).storage)).toEqual({ kind: 'unknown' });
    expect(loadPermission(fakeStorage({ [PERMISSIONS_KEY]: JSON.stringify({ version: 2, granted: true, grantedAt: 1 }) }).storage)).toEqual({ kind: 'unknown' });
    expect(loadPermission(fakeStorage({ [PERMISSIONS_KEY]: JSON.stringify({ version: 1, granted: true, grantedAt: 1, extra: 'x' }) }).storage)).toEqual({ kind: 'unknown' });
    expect(loadPermission(fakeStorage({ [PERMISSIONS_KEY]: 'x'.repeat(MAX_PERMISSIONS_CHARS + 1) }).storage)).toEqual({ kind: 'unknown' });
  });
  it('granted with the saved time; refused when granted:false', () => {
    const g = fakeStorage({ [PERMISSIONS_KEY]: JSON.stringify({ version: 1, granted: true, grantedAt: 1234 }) }).storage;
    expect(loadPermission(g)).toEqual({ kind: 'granted', at: 1234 });
    const r = fakeStorage({ [PERMISSIONS_KEY]: JSON.stringify({ version: 1, granted: false, grantedAt: 1234 }) }).storage;
    expect(loadPermission(r)).toEqual({ kind: 'refused' });
  });
  it('unknown when storage.getItem throws (blocked)', () => {
    const storage: KeyValueStorage = { getItem: () => { throw new Error('blocked'); }, setItem: () => undefined };
    expect(loadPermission(storage)).toEqual({ kind: 'unknown' });
  });
});

describe('savePermission', () => {
  it('writes version, granted, and grantedAt under PERMISSIONS_KEY', () => {
    const { storage, writes } = fakeStorage();
    savePermission(storage, true, 5000);
    expect(writes).toEqual([[PERMISSIONS_KEY, JSON.stringify({ version: 1, granted: true, grantedAt: 5000 })]]);
    expect(loadPermission(storage)).toEqual({ kind: 'granted', at: 5000 });
  });
  it('does nothing with no storage, and never throws when storage.setItem throws', () => {
    expect(() => savePermission(undefined, true, 1)).not.toThrow();
    const storage: KeyValueStorage = { getItem: () => null, setItem: () => { throw new Error('full'); } };
    expect(() => savePermission(storage, true, 1)).not.toThrow();
  });
});

describe('revokePermission', () => {
  it('removes the saved record, so loadPermission goes back to unknown', () => {
    const { storage, removes } = fakeStorage({ [PERMISSIONS_KEY]: JSON.stringify({ version: 1, granted: true, grantedAt: 1 }) });
    revokePermission(storage);
    expect(removes).toEqual([PERMISSIONS_KEY]);
    expect(loadPermission(storage)).toEqual({ kind: 'unknown' });
  });
  it('does nothing with no storage, no removeItem, or a throwing removeItem', () => {
    expect(() => revokePermission(undefined)).not.toThrow();
    expect(() => revokePermission({ getItem: () => null, setItem: () => undefined })).not.toThrow();
    const storage: KeyValueStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => { throw new Error('blocked'); } };
    expect(() => revokePermission(storage)).not.toThrow();
  });
});

describe('canLoadRepository', () => {
  it('true only when granted; unknown and refused both block it', () => {
    expect(canLoadRepository({ kind: 'granted', at: 1 })).toBe(true);
    expect(canLoadRepository({ kind: 'unknown' })).toBe(false);
    expect(canLoadRepository({ kind: 'refused' })).toBe(false);
  });
});
