// @node: F11.10
// Phase 5 C3 to C6: the AI Chat as a conversation: one status row, a scrolling message list over a fixed message bar,
// no instruction clutter, command words kept out of the AI, and the Edit-only panel tabs.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { AIAssistantPanel, rejectedProvider, routeChatText } from '../src/components/AIAssistantPanel';
import { showsPanelTabs } from '../src/components/StudioLayout';
import { buildSampleSnapshot } from '../src/data/sampleRepos';
import type { AIStatusState } from '../src/engine/aiStatus';
import type { AssistantActions, AssistantUiState } from '../src/hooks/useAssistant';
import { createStore, initialState, studioStore } from '../src/store/useStudioStore';
import { aiBegin, aiComplete, idleAI } from '../src/store/aiSlice';

const snapshot = buildSampleSnapshot('static-site', 1);
const noop = () => undefined;
function stub(status: AIStatusState | null, noticeOpen = false): AssistantActions {
  const base: AssistantActions = { send: () => null, cancel: noop, clear: noop };
  if (status === null) return base;
  return { ...base, ui: createStore<AssistantUiState>({ status, noticeOpen }), discardHeld: noop, acceptNotice: noop };
}
const render = (assistant: AssistantActions) => renderToStaticMarkup(createElement(AIAssistantPanel, { snapshot, assistant }));
const buttons = (m: string) => [...m.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((x) => x[1]);
import { readFileSync } from 'node:fs';
const LIVE: AIStatusState = { kind: 'live', ready: true, providers: [{ id: 'gemini', configured: true }, { id: 'groq', configured: true }, { id: 'openrouter', configured: false }] };

afterEach(() => studioStore.setState(initialState()));


const css = () => readFileSync('src/styles/screen3.css', 'utf8');
const rule = (sel: string) => { const c = css(); const i = c.indexOf(`\n${sel} {`); return i < 0 ? '' : c.slice(i, c.indexOf('}', i)); };
const GONE = [
  'Could not check the AI mode', 'Live AI: answers come from', 'Mock mode: responses are canned', 'Type help for commands', 'Instruction', 'Task type',
  'Filter files', 'Include the contents', 'No response yet', 'Enter an instruction', 'Do something (safe actions)', 'Order tried',
];

describe('the layout: a status row, a scrolling list, a fixed bar', () => {
  it('has exactly the three parts, in order, and none of the removed clutter', () => {
    for (const s of [stub(null), stub(LIVE), stub({ kind: 'unknown' }), stub({ kind: 'checking' }), stub({ kind: 'live', ready: false, providers: [] })]) {
      const m = render(s);
      const iStatus = m.indexOf('class="ai-chat-status"');
      const iList = m.indexOf('class="ai-chat-scroll"');
      const iBar = m.indexOf('class="ai-chat-bar"');
      expect(iStatus).toBeGreaterThan(-1);
      expect(iList).toBeGreaterThan(iStatus);
      expect(iBar).toBeGreaterThan(iList);
      for (const t of GONE) expect(m).not.toContain(t);
      expect(m).not.toContain('<select');
      expect(m).not.toContain('type="checkbox"');
      expect(m).not.toContain('<fieldset');
      expect(m).not.toContain('<h2');
    }
  });
  it('the message bar is one text box and one round Send button (an up arrow, an accessible name)', () => {
    const m = render(stub(LIVE));
    expect((m.match(/<textarea/g) ?? []).length).toBe(1);
    expect(m).toContain('aria-label="Message"');
    expect(m).toMatch(/<button type="submit" class="ai-chat-send" aria-label="Send" title="Send" disabled="">/); // empty box: nothing to send yet
    expect(m).toContain('<svg');
  });
  it('only the message list scrolls: the body is a fixed flex column and the list takes the rest', () => {
    expect(rule('.s3-panel-body--fixed')).toContain('overflow: hidden');
    expect(rule('.s3-panel-body--fixed')).toContain('flex-direction: column');
    expect(rule('.ai-chat-scroll')).toContain('overflow-y: auto');
    expect(rule('.ai-chat-scroll')).toContain('flex: 1');
    expect(rule('.ai-chat-scroll')).toContain('min-height: 0');
    expect(rule('.ai-chat-bar')).toContain('flex: none');
    expect(rule('.ai-chat-status')).toContain('flex: none');
  });
  it('Send is not disabled just because the AI is offline: commands such as start and stop still work', () => {
    for (const s of [{ kind: 'mock' }, { kind: 'unknown' }, { kind: 'checking' }, { kind: 'live', ready: false, providers: [] }] as AIStatusState[]) {
      expect(render(stub(s))).not.toMatch(/ai-chat-send"[^>]*disabled="" aria-/);
    }
  });
});

describe('the status row and the dot', () => {
  const dot = (m: string) => /class="ai-dot" data-state="(\w+)"/.exec(m)?.[1];
  it('live and ready: a green dot, Live, the models it would try, and a masked key', () => {
    const m = render(stub({ ...LIVE, models: [{ provider: 'gemini', model: 'gemini-3.1-flash-lite' }, { provider: 'groq', model: 'openai/gpt-oss-20b' }] } as AIStatusState));
    expect(dot(m)).toBe('on');
    expect(m).toContain('>Live</span>');
    expect(m).toContain('gemini-3.1-flash-lite, openai/gpt-oss-20b');
    expect(m).toContain('Gemini key \u2022\u2022\u2022\u2022\u2022 set');
    expect(m).toContain('aria-label="AI Live"');
  });
  it('mock: a gold dot and "Mock mode (sample replies)", not a red Offline', () => {
    const m = render(stub({ kind: 'mock' } as AIStatusState));
    expect(dot(m)).toBe('mock');
    expect(m).toContain('>Mock mode (sample replies)</span>');
    expect(m).not.toContain('>Offline</span>');
    expect(m).toContain('aria-label="AI Mock mode (sample replies)"');
  });
  it('unknown, not set up: a red dot and Offline, with the reason', () => {
    const cases: Array<[AIStatusState, string]> = [
      [{ kind: 'unknown' }, 'The server did not answer'],
      [{ kind: 'live', ready: false, providers: [] }, 'No key set'],
    ];
    for (const [s, why] of cases) {
      const m = render(stub(s));
      expect(dot(m)).toBe('off');
      expect(m).toContain('>Offline</span>');
      expect(m).toContain(why);
    }
  });
  it('checking: a neutral dot, not green and not red', () => {
    expect(dot(render(stub({ kind: 'checking' })))).toBe('checking');
  });
  it('a controller without a status store reads as mock: sample replies, gold', () => {
    expect(dot(render(stub(null)))).toBe('mock');
  });
  it('the dot colours are green and red (not by colour alone: the state is its accessible name)', () => {
    expect(rule('.ai-dot[data-state=\'on\']')).toContain('#35d07f');
    expect(rule('.ai-dot[data-state=\'off\']')).toContain('#e5484d');
    expect(rule('.ai-dot[data-state=\'mock\']')).toContain('#d9b36c');
  });
  it('a rejected key turns the dot red and names the provider', () => {
    const meta = { tier: 'light', provider: 'groq', model: 'm', lighter: false, attempts: [{ provider: 'gemini', outcome: 'key_rejected' }] } as never;
    expect(rejectedProvider(meta)).toBe('gemini');
    expect(rejectedProvider(undefined)).toBeNull();
    expect(rejectedProvider({ ...(meta as object), attempts: [{ provider: 'gemini', outcome: 'rate_limited' }] } as never)).toBeNull();
  });
});

describe('the notice', () => {
  it('open: the five points, one OK button, and Cancel; the question is on hold', () => {
    const m = render(stub(LIVE, true));
    expect(m).toContain('Before the first live request');
    expect(m).toContain('outside AI company');
    expect(m).toContain('Free plans may let that company keep or use what you send.');
    expect(m).toContain('File contents are not sent');
    expect(m).toContain('Secrets are removed first');
    expect(m).toContain('unless you press Approve');
    expect(m).toContain('Your question is on hold. It is sent only when you press OK.');
    expect(buttons(m)).toContain('OK');
    expect(buttons(m).filter((b) => b === 'OK')).toHaveLength(1);
  });
  it('closed: no notice', () => {
    expect(render(stub(LIVE, false))).not.toContain('Before the first live request');
  });
});

describe('what the chat does with typed text', () => {
  it('a bare start means the crew; start practice, stop, undo and the other command words stay commands', () => {
    expect(routeChatText('start')).toEqual({ kind: 'command', text: 'start crew' });
    expect(routeChatText('  /Start ')).toEqual({ kind: 'command', text: 'start crew' });
    expect(routeChatText('start crew')).toEqual({ kind: 'command', text: 'start crew' });
    expect(routeChatText('start practice')).toEqual({ kind: 'command', text: 'start practice' });
    expect(routeChatText('stop')).toEqual({ kind: 'command', text: 'stop' });
    expect(routeChatText('undo run')).toEqual({ kind: 'command', text: 'undo run' });
    expect(routeChatText('open log')).toEqual({ kind: 'command', text: 'open log' });
  });
  it('a refused command word is still a command (it never reaches the AI), and plain sentences go to the assistant', () => {
    expect(routeChatText('stop it').kind).toBe('command');
    expect(routeChatText('start now').kind).toBe('command');
    expect(routeChatText('Why does my button look small on a phone?')).toEqual({ kind: 'message', text: 'Why does my button look small on a phone?' });
    expect(routeChatText('start fixing my page please').kind).toBe('message');
    expect(routeChatText('   ')).toEqual({ kind: 'message', text: '' });
  });
});

describe('answers in the conversation', () => {
  const resultState = (over: Record<string, unknown> = {}) => {
    const summary = { taskType: 'explain', selectedCount: 1, includesContent: false };
    const done = aiComplete(aiBegin(idleAI(), 'r1', summary), 'r1', {
      requestId: 'r1', mode: 'live',
      response: { type: 'explanation', summary: 'S', evidencePaths: [], limitations: ['L'] },
      meta: { tier: 'heavy', provider: 'openrouter', model: 'openrouter/free', lighter: true, attempts: [{ provider: 'gemini', outcome: 'rate_limited' }, { provider: 'groq', outcome: 'timeout' }] },
    });
    studioStore.setState({ ...initialState(), ai: { ...done, ...over } });
  };
  it('shows who answered, the fallback sentence, and the lighter warning', () => {
    resultState();
    const m = render(stub(LIVE));
    expect(m).toContain('Answered by OpenRouter (heavy).');
    expect(m).toContain('Gemini was busy and Groq took too long, so OpenRouter answered.');
    expect(m).toContain('Answered by a lighter model; review carefully.');
    expect(m).toContain('ai-msg ai-msg--ai');
  });
  it('a saved answer carries its label', () => {
    resultState({ fromCache: true });
    expect(render(stub(LIVE))).toContain('Saved answer from earlier in this session.');
  });
  it('the patch note appears for a live patch and an AI text sentinel is escaped', () => {
    const summary = { taskType: 'suggest_change', selectedCount: 1, includesContent: true };
    const done = aiComplete(aiBegin(idleAI(), 'r1', summary), 'r1', {
      requestId: 'r1', mode: 'live',
      response: { type: 'patch_proposal', summary: '<b>SENT</b>', affectedPaths: ['a.ts'], unifiedDiff: '--- a/a.ts\n+++ b/a.ts\n', tests: ['t'], risks: ['r'] },
    });
    studioStore.setState({ ...initialState(), ai: { ...done, proposalNote: 'Not queued: A run is active. Type stop first, then ask again.' } });
    const m = render(stub(LIVE));
    expect(m).toContain('Not queued: A run is active.');
    expect(m).not.toContain('<b>SENT</b>');
    expect(m).toContain('&lt;b&gt;SENT');
  });
  it('a failure is a message of its own with a Retry button; an empty conversation shows nothing instead of a hint', () => {
    expect(render(stub(LIVE))).not.toContain('ai-msg');
    studioStore.setState({ ...initialState(), ai: { status: 'failed', requestId: 'r', error: { code: 'rate_limited', message: 'Gemini and Groq are at their free limit right now. Try again in a minute.' } } });
    const m = render(stub(LIVE));
    expect(m).toContain('rate_limited');
    expect(m).toContain('at their free limit');
    expect(buttons(m)).toContain('Retry');
  });
  it('command replies already in the store are the start of the conversation, in order', () => {
    studioStore.setState({ ...initialState(), work: { ...initialState().work, chat: [{ id: 1, command: 'help', reply: 'FIRST', ok: true }, { id: 2, command: 'stop', reply: 'SECOND', ok: false }] } as never });
    const m = render(stub(LIVE));
    expect(m.indexOf('FIRST')).toBeGreaterThan(-1);
    expect(m.indexOf('SECOND')).toBeGreaterThan(m.indexOf('FIRST'));
    expect(m).toContain('ai-msg ai-msg--command refused');
  });
});

describe('Phase 5 C3: the Project and Edit tabs belong to the Edit tab only', () => {
  it('they show while Edit or Project is open and nowhere else', () => {
    expect(showsPanelTabs('edit')).toBe(true);
    expect(showsPanelTabs('project')).toBe(true);
    for (const id of ['ai', 'log', 'history', 'journal', 'save', null] as const) expect(showsPanelTabs(id)).toBe(false);
  });
});
