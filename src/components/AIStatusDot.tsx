// @node: F11.10
// Phase 5 C5: the small round status dot next to the AI Chat title: green when a live AI key is set and accepted, red when
// the AI is offline or the key is missing or not accepted, grey while it is being checked, gold in mock mode (sample replies work). Props only; no colour alone:
// the state is also its accessible name.
export type AIDotState = 'on' | 'off' | 'checking' | 'mock';

export function AIStatusDot({ state, label }: { state: AIDotState; label: string }) {
  return <span className="ai-dot" data-state={state} role="img" aria-label={`AI ${label}`} title={`AI ${label}`} />;
}
