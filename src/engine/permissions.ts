// @node: F1.7
// Phase 5 B4: the one-time, upfront permission the app asks before it loads any repository. It covers both
// things the app does with your code once a repository is loaded:
//   - server preview: your file text (the practice copy) is sent to this app's own server to build the
//     sanitized Sandbox preview (never to a third party, never to GitHub again, and never your real files —
//     only the practice copy in this browser tab);
//   - file-read / Deep Audit: short, redacted lines of your file text may be sent to the free AI, when you ask
//     the crew to run (the automatic Start/Stop icon on Screen 5, Phase 5 E4) or run Deep Audit yourself.
// A plain yes/no, asked once per browser (saved in localStorage, not per session): there is no separate
// confirmation inside the crew run itself (Phase 5 E4 decision) because this upfront step already covers it.
// Revoke (in Settings) clears the saved choice, so the next repository load asks again.
import { z } from 'zod';

export const PERMISSIONS_KEY = 'patchbay.permissions.v1';
export const MAX_PERMISSIONS_CHARS = 256;

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export const PermissionRecordSchema = z.strictObject({
  version: z.literal(1),
  /** Both permissions are granted or refused together: one upfront question, not two tick boxes (Phase 5 B4 decision). */
  granted: z.boolean(),
  grantedAt: z.number().int().min(0),
});
export type PermissionRecord = z.infer<typeof PermissionRecordSchema>;

export type PermissionState = { kind: 'unknown' } | { kind: 'granted'; at: number } | { kind: 'refused' };

/** Returns the saved choice, or `unknown` for anything missing, damaged, or old (so the dialog is asked again). */
export function loadPermission(storage: KeyValueStorage | undefined): PermissionState {
  if (!storage) return { kind: 'unknown' };
  let text: string | null;
  try {
    text = storage.getItem(PERMISSIONS_KEY);
  } catch {
    return { kind: 'unknown' };
  }
  if (text === null || text.length > MAX_PERMISSIONS_CHARS) return { kind: 'unknown' };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { kind: 'unknown' };
  }
  const parsed = PermissionRecordSchema.safeParse(data);
  if (!parsed.success) return { kind: 'unknown' };
  return parsed.data.granted ? { kind: 'granted', at: parsed.data.grantedAt } : { kind: 'refused' };
}

/** Saves the choice. Swallows every failure (blocked, full, unavailable): the app still works, it just asks again next time. */
export function savePermission(storage: KeyValueStorage | undefined, granted: boolean, now: number): void {
  if (!storage) return;
  try {
    const record: PermissionRecord = { version: 1, granted, grantedAt: now };
    storage.setItem(PERMISSIONS_KEY, JSON.stringify(record));
  } catch {
    /* storage blocked or full: the dialog will ask again next time */
  }
}

/** Revoke (Settings): clears the saved choice entirely, so the next repository load asks again from `unknown`. */
export function revokePermission(storage: KeyValueStorage | undefined): void {
  if (!storage) return;
  try {
    storage.removeItem?.(PERMISSIONS_KEY);
  } catch {
    /* storage blocked: nothing to clear */
  }
}

/** Pure: a repository load may start only once permission is granted; `unknown` and `refused` both block it (the dialog, not a silent default, decides). */
export function canLoadRepository(state: PermissionState): boolean {
  return state.kind === 'granted';
}
