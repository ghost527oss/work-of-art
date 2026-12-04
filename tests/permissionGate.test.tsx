// @node: F1.7
// Phase 5 B4: the upfront permission gate on the Start screen. Tested by calling the StartScreen and
// PermissionDialog component functions directly (as tests/sessionUi.test.tsx already does for
// ResetSessionView) and walking the returned element tree for handlers, since under Node (no DOM, no
// localStorage) useEffect never runs and a native <dialog> never actually opens.
import { readFileSync } from 'node:fs';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StartScreen, type StartScreenProps } from '../src/components/StartScreen';
import { PermissionDialog } from '../src/components/screen1/PermissionDialog';
import { createPermissionGateController, type PermissionGateView } from '../src/hooks/usePermissionGate';
import { PERMISSIONS_KEY } from '../src/engine/permissions';

const noop = () => undefined;
const html = (el: ReactElement) => renderToStaticMarkup(el);

describe('StartScreen + the permission gate', () => {
  const base: StartScreenProps = { onSubmit: () => null, onSample: noop };

  it('renders the PermissionDialog closed by default (SSR output has no [open])', () => {
    const h = html(createElement(StartScreen, base));
    expect(h).toContain('s1-pop--permission');
    expect(h).not.toMatch(/s1-pop--permission[^>]*\bopen\b/);
  });

});

describe('createPermissionGateController', () => {
  function fakeStorage() {
    const data = new Map<string, string>();
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v), removeItem: (k: string) => data.delete(k) };
  }

  it('guard runs the action at once when already granted', () => {
    const storage = fakeStorage();
    storage.setItem(PERMISSIONS_KEY, JSON.stringify({ version: 1, granted: true, grantedAt: 1 }));
    const c = createPermissionGateController({ storage, now: () => 1 });
    let ran = false;
    const views: PermissionGateView[] = [];
    c.guard(() => { ran = true; }, (v) => views.push(v));
    expect(ran).toBe(true);
    expect(views).toEqual([]); // no state change: the dialog never opened
  });

  it('guard holds the action and opens the dialog when unknown or refused', () => {
    const c = createPermissionGateController({ storage: fakeStorage(), now: () => 1 });
    let ran = false;
    const views: PermissionGateView[] = [];
    c.guard(() => { ran = true; }, (v) => views.push(v));
    expect(ran).toBe(false);
    expect(views).toEqual([{ open: true, granted: false }]);
  });

  it('allow saves granted:true, closes the dialog, and then runs the held action', () => {
    const storage = fakeStorage();
    const c = createPermissionGateController({ storage, now: () => 42 });
    const order: string[] = [];
    c.guard(() => order.push('ran'), () => undefined);
    c.allow((v) => order.push(`view:${JSON.stringify(v)}`));
    expect(order).toEqual(['view:{"open":false,"granted":true}', 'ran']); // closed and granted BEFORE the held action runs
    expect(JSON.parse(storage.getItem(PERMISSIONS_KEY)!)).toEqual({ version: 1, granted: true, grantedAt: 42 });
  });

  it('refuse saves granted:false, closes the dialog, and never runs the held action', () => {
    const storage = fakeStorage();
    const c = createPermissionGateController({ storage, now: () => 7 });
    let ran = false;
    c.guard(() => { ran = true; }, () => undefined);
    const views: PermissionGateView[] = [];
    c.refuse((v) => views.push(v));
    expect(ran).toBe(false);
    expect(views).toEqual([{ open: false, granted: false }]);
    expect(JSON.parse(storage.getItem(PERMISSIONS_KEY)!)).toEqual({ version: 1, granted: false, grantedAt: 7 });
  });

  it('revoke clears the saved choice, so a later guard opens the dialog again', () => {
    const storage = fakeStorage();
    const c = createPermissionGateController({ storage, now: () => 1 });
    c.guard(() => undefined, () => undefined);
    c.allow(() => undefined);
    expect(c.view()).toEqual({ open: false, granted: true });
    const views: PermissionGateView[] = [];
    c.revoke((v) => views.push(v));
    expect(views).toEqual([{ open: false, granted: false }]);
    let ran = false;
    c.guard(() => { ran = true; }, () => undefined);
    expect(ran).toBe(false); // asks again
  });
});

describe('dismissing the gate (Escape)', () => {
  function fakeStorage() {
    const data = new Map<string, string>();
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v), removeItem: (k: string) => data.delete(k) };
  }
  it('dismiss closes the dialog, drops the held action, saves nothing, and the next guard opens it again', () => {
    const storage = fakeStorage();
    const c = createPermissionGateController({ storage, now: () => 1 });
    let ran = 0;
    const views: PermissionGateView[] = [];
    c.guard(() => { ran++; }, (v) => views.push(v));
    c.dismiss((v) => views.push(v));
    expect(views).toEqual([{ open: true, granted: false }, { open: false, granted: false }]);
    expect(storage.getItem(PERMISSIONS_KEY)).toBeNull();
    c.guard(() => { ran++; }, (v) => views.push(v));
    expect(views.at(-1)).toEqual({ open: true, granted: false }); // not frozen
    c.allow(() => undefined);
    expect(ran).toBe(1); // only the second, current action ran
  });
  it('dismiss with nothing open is a no-op (the close event that follows Allow or Not now changes nothing)', () => {
    const c = createPermissionGateController({ storage: fakeStorage(), now: () => 1 });
    const views: PermissionGateView[] = [];
    c.dismiss((v) => views.push(v));
    c.guard(() => undefined, () => undefined);
    c.allow(() => undefined);
    c.dismiss((v) => views.push(v));
    expect(views).toEqual([]);
  });
  it('the dialog wires both the cancel (Escape) and close events to onDismiss, and StartScreen passes the gate\'s dismiss', () => {
    const dialog = readFileSync('src/components/screen1/PermissionDialog.tsx', 'utf8');
    expect(dialog).toContain('onCancel={(e) => { e.preventDefault(); onDismiss(); }}');
    expect(dialog).toContain('onClose={() => onDismiss()}');
    expect(readFileSync('src/components/StartScreen.tsx', 'utf8')).toContain('onDismiss={permission.actions.dismiss}');
  });
});

describe('PermissionDialog', () => {
  it('names both permissions in plain text: server preview and file-read / Deep Audit', () => {
    const h = html(createElement(PermissionDialog, { open: true, onAllow: noop, onRefuse: noop, onDismiss: noop }));
    expect(h).toContain('Server preview');
    expect(h).toContain('Deep Audit');
    expect(h).toContain('redacted');
  });
  it('mentions Settings and Revoke, and that Not now cancels loading', () => {
    const h = html(createElement(PermissionDialog, { open: true, onAllow: noop, onRefuse: noop, onDismiss: noop }));
    expect(h).toContain('Settings');
    expect(h).toContain('Revoke');
    expect(h).toContain('cancels loading');
  });
  it('has exactly two buttons: Allow and continue, Not now', () => {
    const h = html(createElement(PermissionDialog, { open: true, onAllow: noop, onRefuse: noop, onDismiss: noop }));
    const buttons = [...h.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1]);
    expect(buttons).toEqual(['Allow and continue', 'Not now']);
  });
});
