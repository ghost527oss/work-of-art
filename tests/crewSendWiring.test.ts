// @node: F14.8
// Regression for the A14 browser gate: `assistant.send` answers `null` when a request STARTED (or is held for the first-request
// notice). The hook once wrote `send?.(input) ?? 'The AI is not available.'`, which turned that success into a refusal, so no Deep
// Audit window and no AI fix was ever sent in the real app. These tests pin the wiring helper and the source of the hook.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { SendInput } from '../src/hooks/useAssistant';
import { AI_UNAVAILABLE, sendThroughAssistant } from '../src/hooks/useCrewRun';

const INPUT = { queueOwned: true } as unknown as SendInput;

describe('sendThroughAssistant (A14 gate fix)', () => {
  it('passes a null answer through: null means the request started', () => {
    const send = vi.fn(() => null);
    expect(sendThroughAssistant({ send }, INPUT)).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(INPUT);
  });

  it('passes a refusal message through unchanged', () => {
    expect(sendThroughAssistant({ send: () => 'Still checking the AI mode. Try again in a moment.' }, INPUT)).toBe('Still checking the AI mode. Try again in a moment.');
  });

  it('says the AI is not available only when there is no assistant or no send', () => {
    expect(sendThroughAssistant(undefined, INPUT)).toBe(AI_UNAVAILABLE);
    expect(sendThroughAssistant({}, INPUT)).toBe(AI_UNAVAILABLE);
    expect(AI_UNAVAILABLE).toBe('The AI is not available.');
  });

  it('keeps `this` of the assistant object', () => {
    const assistant = { tag: 'a', send(this: { tag: string }) { return this.tag === 'a' ? null : 'lost this'; } };
    expect(sendThroughAssistant(assistant as never, INPUT)).toBeNull();
  });
});

describe('useCrewRun source (A14 gate fix)', () => {
  it('never falls back with ?? after a send call (null is the success value)', () => {
    const src = readFileSync('src/hooks/useCrewRun.ts', 'utf8');
    expect(src).not.toMatch(/send\??\.?\([^)]*\)\s*\?\?/);
    expect(src).toMatch(/sendThroughAssistant\(optionsRef\.current\.assistant, input\)/);
  });
});
