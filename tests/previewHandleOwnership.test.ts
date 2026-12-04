// @node: F17.11
// Phase 5 B4: Screen 5's mini preview may publish the crew's measuring hooks (`previewHandle.canMeasureNow`
// etc.) while the Preview pop-up's SandboxPanel is not mounted, and must step aside the moment it is — never
// two owners of `previewHandle` at once, and a late owner must never wrongly clear a newer one's hooks. This
// is the same identity-checked hand-off `Screen5MiniPreview.tsx` and `SandboxPanel.tsx` both use; it is
// exercised directly here (no React, no DOM) since the pattern itself is what needs to hold.
import { afterEach, describe, expect, it } from 'vitest';
import { clearCrewHooks, previewHandle } from '../src/edit/previewHandle';

/** Mirrors the cleanup each owner installs: clear only if nothing newer already replaced these hooks. */
function claim(name: string) {
  const canMeasureNow = () => true;
  const ensureMeasurable = async () => ({ ok: true, switchedToLookOnly: false });
  const checkAll = async () => ({ status: 'done' as const });
  previewHandle.canMeasureNow = canMeasureNow;
  previewHandle.ensureMeasurable = ensureMeasurable;
  previewHandle.checkAll = checkAll;
  return { name, release: () => { if (previewHandle.canMeasureNow === canMeasureNow) clearCrewHooks(); } };
}

afterEach(() => clearCrewHooks());

describe('previewHandle ownership hand-off', () => {
  it('starts with no owner: canMeasureNow is null', () => {
    expect(previewHandle.canMeasureNow).toBeNull();
  });

  it('a single owner publishes, then releases cleanly back to null', () => {
    const mini = claim('mini');
    expect(previewHandle.canMeasureNow).not.toBeNull();
    mini.release();
    expect(previewHandle.canMeasureNow).toBeNull();
  });

  it('a second owner (the Preview pop-up opening) overwrites the first; the first\'s later release does not clear the second\'s hooks', () => {
    const mini = claim('mini');
    const sandboxFirstHooks = previewHandle.canMeasureNow;
    const sandbox = claim('sandbox'); // SandboxPanel mounted: it simply overwrites, same as the real components do
    expect(previewHandle.canMeasureNow).not.toBe(sandboxFirstHooks);
    mini.release(); // the mini preview's own cleanup runs after the pop-up already took over
    expect(previewHandle.canMeasureNow).not.toBeNull(); // still the pop-up's hooks: the mini preview's release was a no-op
    sandbox.release();
    expect(previewHandle.canMeasureNow).toBeNull();
  });

  it('the pop-up closing (release) hands measuring back to whichever mini preview claims it next', () => {
    const sandbox = claim('sandbox');
    sandbox.release();
    expect(previewHandle.canMeasureNow).toBeNull(); // the gap `canOwn` reads as true
    const mini = claim('mini');
    expect(previewHandle.canMeasureNow).not.toBeNull();
    mini.release();
    expect(previewHandle.canMeasureNow).toBeNull();
  });

  it('clearCrewHooks notifies every onSandboxGone listener exactly once per release', async () => {
    const { onSandboxGone } = await import('../src/edit/previewHandle');
    let calls = 0;
    const off = onSandboxGone(() => { calls++; });
    const owner = claim('x');
    owner.release();
    expect(calls).toBe(1);
    off();
  });
});
