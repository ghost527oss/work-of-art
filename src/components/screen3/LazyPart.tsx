// @node: F16.1
// Loads one heavy part of Screen 3 on demand. While it loads, a small placeholder stands in its place; if it
// fails, only that place shows one short line with a "Try again" icon. A failed part never blanks the screen.
import { Component, Suspense, lazy, useMemo, useState, type ComponentType, type ErrorInfo, type ReactNode } from 'react';
import { IconButton } from './IconButton';

export class PartBoundary extends Component<{ fallback: ReactNode; name: string; children?: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  componentDidCatch(error: unknown, _info: ErrorInfo): void {
    console.warn(`[screen3] the ${this.props.name} part could not be shown: ${error instanceof Error ? error.message : 'unknown error'}`);
  }
  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function PartError({ name, onRetry, quiet }: { name: string; onRetry(): void; quiet?: boolean }) {
  if (quiet) return null;
  return (
    <p className="s3-part-error" role="status">
      <span>{name} did not load.</span>
      <IconButton icon="refresh" label="Try again" size="sm" onClick={onRetry} />
    </p>
  );
}

export function PartLoading({ name, quiet }: { name: string; quiet?: boolean }) {
  if (quiet) return null;
  return <span className="s3-part-loading" role="status" aria-label={`Loading ${name}`} />;
}

export interface LazyPartProps<P extends object> {
  name: string;
  load: () => Promise<{ default: ComponentType<P> }>;
  props: P;
  /** Render nothing while loading or after a failure (decorations such as the skeleton). */
  quiet?: boolean;
}

export function LazyPart<P extends object>({ name, load, props, quiet }: LazyPartProps<P>) {
  const [attempt, setAttempt] = useState(0);
  // A new lazy component per attempt, so "Try again" really imports again.
  const Part = useMemo(() => lazy(load), [attempt]);
  return (
    <PartBoundary key={attempt} name={name} fallback={<PartError name={name} quiet={quiet} onRetry={() => setAttempt((n) => n + 1)} />}>
      <Suspense fallback={<PartLoading name={name} quiet={quiet} />}>
        <Part {...props} />
      </Suspense>
    </PartBoundary>
  );
}
