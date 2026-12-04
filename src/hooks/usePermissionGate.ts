// @node: F1.7
// Phase 5 B4: the Start screen's gate in front of loading a repository (a typed URL or a sample). Shows the
// upfront permission dialog once per browser (localStorage-backed); a repository load proceeds only after
// `canLoadRepository` is true. Allow saves the choice and runs the action that was held; Not now closes the
// dialog without running anything (and without saving a refusal: `refused` is written so the Settings Revoke
// control has something to show, but a bare close with no choice yet leaves `unknown`, which asks again).
import { useRef, useState } from 'react';
import { browserStorage } from '../store/layoutStorage';
import { canLoadRepository, loadPermission, revokePermission, savePermission, type PermissionState } from '../engine/permissions';

export interface PermissionGateActions {
  /** Wrap any "start loading a repository" action: runs it at once if permission is granted, else opens the dialog and holds it. */
  guard(run: () => void): void;
  allow(): void;
  refuse(): void;
  /** Escape or a bare close: closes the dialog and drops the held action, saving nothing (it asks again next time). */
  dismiss(): void;
  /** Settings: clears the saved choice, so the next load asks again. */
  revoke(): void;
}

export interface PermissionGate {
  open: boolean;
  granted: boolean;
  actions: PermissionGateActions;
}

export interface PermissionGateDeps {
  storage: ReturnType<typeof browserStorage>;
  now(): number;
}

export interface PermissionGateView { open: boolean; granted: boolean }

/** Pure of React: the gate's state machine (held action, open/closed, granted/not), driven by plain calls.
    `onChange` is called with the new view every time it changes, so the hook below just mirrors it into state. */
export function createPermissionGateController(deps: PermissionGateDeps) {
  let state: PermissionState = loadPermission(deps.storage);
  let open = false;
  let held: (() => void) | null = null;

  const view = (): PermissionGateView => ({ open, granted: canLoadRepository(state) });

  return {
    view,
    guard(run: () => void, onChange: (v: PermissionGateView) => void): void {
      if (canLoadRepository(state)) { run(); return; }
      held = run;
      open = true;
      onChange(view());
    },
    allow(onChange: (v: PermissionGateView) => void): void {
      savePermission(deps.storage, true, deps.now());
      state = loadPermission(deps.storage);
      open = false;
      const run = held;
      held = null;
      onChange(view());
      run?.();
    },
    refuse(onChange: (v: PermissionGateView) => void): void {
      savePermission(deps.storage, false, deps.now());
      state = loadPermission(deps.storage);
      open = false;
      held = null;
      onChange(view());
    },
    dismiss(onChange: (v: PermissionGateView) => void): void {
      if (!open && held === null) return;
      open = false;
      held = null;
      onChange(view());
    },
    revoke(onChange: (v: PermissionGateView) => void): void {
      revokePermission(deps.storage);
      state = loadPermission(deps.storage);
      onChange(view());
    },
  };
}

export function usePermissionGate(): PermissionGate {
  const storage = useRef(browserStorage());
  const controllerRef = useRef<ReturnType<typeof createPermissionGateController> | null>(null);
  if (!controllerRef.current) controllerRef.current = createPermissionGateController({ storage: storage.current, now: () => Date.now() });
  const [view, setView] = useState<PermissionGateView>(() => controllerRef.current!.view());

  return {
    open: view.open,
    granted: view.granted,
    actions: {
      guard: (run) => controllerRef.current!.guard(run, setView),
      allow: () => controllerRef.current!.allow(setView),
      refuse: () => controllerRef.current!.refuse(setView),
      dismiss: () => controllerRef.current!.dismiss(setView),
      revoke: () => controllerRef.current!.revoke(setView),
    },
  };
}
