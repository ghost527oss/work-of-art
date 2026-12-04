// @node: F2.7
// @node: F11.10 (Phase 3A: notice, saved answers)
// @node: F4.9 (optional harness prop: commands, proposal card, replies)
// Phase 5 C4 to C6: the AI Chat is a conversation, as in Gemini or ChatGPT. The outer container never scrolls: one status
// row on top, the message history (the only part that scrolls) in the middle, and the message bar fixed at the bottom.
// A plain message goes to the assistant; the command words (`start` for the crew, `stop`, `undo` and the rest) are handled
// here and never reach the AI. All text is rendered as React text, never as HTML.
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { AI_LIMITS } from '../config/budgets-proxy';
import { parseCommand } from '../engine/commands';
import { NOT_SET_UP_LINE, chatStatusFor } from '../engine/aiNotes';
import { useAssistantUi, type AssistantActions, type SendInput } from '../hooks/useAssistant';
import type { HarnessActions } from '../hooks/useHarness';
import { useStudioStore } from '../store/useStudioStore';
import type { AIMeta, AIProviderId, AIResult, ApiError, RepoSnapshot } from '../types/contracts';
import { AINotice } from './AINotice';
import { AIResponseView } from './AIResponseView';
import { AIStatusDot } from './AIStatusDot';
import { ProposalCard } from './ProposalCard';
import { Icon } from './screen3/icons';

/** One line of the conversation. */
export type ChatMessage =
  | { id: number; role: 'user'; text: string }
  | { id: number; role: 'command'; command: string; reply: string; ok: boolean }
  | { id: number; role: 'ai'; result: AIResult; fromCache: boolean; proposalNote?: string | undefined }
  | { id: number; role: 'error'; error: ApiError };

type NewMessage = ChatMessage extends infer M ? (M extends { id: number } ? Omit<M, 'id'> & { id?: number } : never) : never;

interface Props {
  snapshot: RepoSnapshot;
  assistant: AssistantActions;
  /** Sub-phase 2B. When absent the panel only talks to the assistant. */
  harness?: HarnessActions;
}

/**
 * What the chat does with typed text. A bare `start` means the crew (the chat's own meaning; `start practice` still works),
 * everything else goes through the same command parser as before. Pure.
 */
export function routeChatText(text: string): { kind: 'command'; text: string } | { kind: 'message'; text: string } {
  const t = text.trim();
  if (/^\/?start$/i.test(t)) return { kind: 'command', text: 'start crew' };
  return parseCommand(t).kind === 'none' ? { kind: 'message', text: t } : { kind: 'command', text: t };
}

/** The provider whose key the last answer's attempts say was not accepted, if any. Pure. */
export function rejectedProvider(meta: AIMeta | undefined): AIProviderId | null {
  const a = meta?.attempts.find((x) => x.outcome === 'key_rejected');
  return a ? a.provider : null;
}

export function AIAssistantPanel({ snapshot, assistant, harness }: Props) {
  const ai = useStudioStore((s) => s.ai);
  const proposal = useStudioStore((s) => s.work.proposal);
  const chat = useStudioStore((s) => s.work.chat);
  const edges = useStudioStore((s) => s.understanding.result?.edges);
  const uiState = useAssistantUi(assistant);
  const [text, setText] = useState('');
  // What the store already holds (command replies, an answer or a failure from before) is the start of the conversation.
  const [thread, setThread] = useState<ChatMessage[]>(() => {
    const start: ChatMessage[] = chat.map((l) => ({ id: l.id, role: 'command' as const, command: l.command, reply: l.reply, ok: l.ok }));
    if (ai.status === 'done' && ai.result) start.push({ id: 900_000, role: 'ai', result: ai.result, fromCache: ai.fromCache === true, proposalNote: ai.proposalNote });
    else if (ai.status === 'failed' && ai.error) start.push({ id: 900_001, role: 'error', error: ai.error });
    return start;
  });
  const [inlineError, setInlineError] = useState('');
  const nextId = useRef(1_000_000);
  const seenChat = useRef(new Set<number>(chat.map((l) => l.id)));
  const seenResult = useRef<unknown>(ai.result);
  const seenError = useRef<unknown>(ai.error);
  const lastInput = useRef<Omit<SendInput, 'bypassCache'> | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const pending = ai.status === 'pending';
  const notSetUp = uiState.status.kind === 'live' && !uiState.status.ready;
  const status = useMemo(() => chatStatusFor(uiState.status, rejectedProvider(ai.result?.meta)), [uiState.status, ai.result]);

  // Leaving the panel (another panel opens, or it closes) drops a question that is waiting for the notice.
  useEffect(() => () => assistant.discardHeld?.(), [assistant]);

  const push = (m: NewMessage) => setThread((prev) => [...prev, { ...m, id: m.id ?? nextId.current++ } as ChatMessage].slice(-200));

  // Command replies arrive in the store a moment after the command: they join the conversation in order.
  useEffect(() => {
    for (const l of chat) {
      if (seenChat.current.has(l.id)) continue;
      seenChat.current.add(l.id);
      push({ id: l.id, role: 'command', command: l.command, reply: l.reply, ok: l.ok });
    }
  }, [chat]);

  // An answer (or a saved answer) and a failure each join the conversation once.
  useEffect(() => {
    if (ai.status === 'done' && ai.result && ai.result !== seenResult.current) {
      seenResult.current = ai.result;
      push({ role: 'ai', result: ai.result, fromCache: ai.fromCache === true, proposalNote: ai.proposalNote });
    } else if (ai.status === 'failed' && ai.error && ai.error !== seenError.current) {
      seenError.current = ai.error;
      push({ role: 'error', error: ai.error });
    }
  }, [ai]);

  // The newest line is always in view.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [thread.length, pending, proposal, uiState.noticeOpen]);

  const tooLong = text.length > AI_LIMITS.maxInstructionChars;

  function send(raw: string) {
    const routed = routeChatText(raw);
    if (routed.text === '') return;
    if (routed.kind === 'command') {
      if (!harness) return;
      push({ role: 'user', text: raw.trim() });
      harness.submitText(routed.text);
      setText('');
      setInlineError('');
      return;
    }
    if (pending || tooLong) return;
    if (notSetUp) { setInlineError(NOT_SET_UP_LINE); return; }
    // File contents are never sent from the chat box; the assistant sees file names and how files connect (B4 adds the one-time permission).
    const input: Omit<SendInput, 'bypassCache'> = { snapshot, instruction: routed.text, taskType: 'explain', selectedPaths: [], includeContent: false, edges };
    lastInput.current = input;
    const msg = assistant.send(input);
    if (msg) { setInlineError(msg); return; }
    push({ role: 'user', text: routed.text });
    setText('');
    setInlineError('');
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    send(text);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send(text);
    }
  }

  return (
    <section className="ai-chat" aria-label="AI Chat">
      <div className="ai-chat-status" role="status" data-state={status.state}>
        <AIStatusDot state={status.state} label={status.label} />
        <span className="ai-chat-live">{status.label}</span>
        {status.models.length > 0 && <span className="ai-chat-models" title={status.models.join(', ')}>{status.models.join(', ')}</span>}
        <span className="ai-chat-key">{status.key}</span>
      </div>

      <div className="ai-chat-scroll" ref={scroller} aria-live="polite" aria-label="Conversation">
        {thread.map((m) => (
          <div key={m.id} className={`ai-msg ai-msg--${m.role}${m.role === 'command' && !m.ok ? ' refused' : ''}`}>
            {m.role === 'user' && <p>{m.text}</p>}
            {m.role === 'command' && <p><strong>{m.command}</strong>: {m.reply}</p>}
            {m.role === 'ai' && (
              <AIResponseView
                response={m.result.response}
                mode={m.result.mode}
                meta={m.result.meta}
                fromCache={m.fromCache}
                proposalNote={m.proposalNote}
                onAskAgain={lastInput.current ? () => { if (lastInput.current) setInlineError(assistant.send({ ...lastInput.current, bypassCache: true }) ?? ''); } : undefined}
              />
            )}
            {m.role === 'error' && (
              <div className="error-panel" role="alert">
                <p><strong>{m.error.code}</strong>: {m.error.message}</p>
                <button type="button" onClick={assistant.clear}>Retry</button>
              </div>
            )}
          </div>
        ))}
        {harness && proposal && (
          <ProposalCard proposal={proposal} onApprove={() => harness.run('approve')} onReject={() => harness.run('reject')} />
        )}
        {uiState.noticeOpen && (
          <AINotice status={uiState.status} onOk={() => assistant.acceptNotice?.()} onCancel={() => assistant.discardHeld?.()} />
        )}
        {pending && <p role="status" className="ai-pending ai-msg ai-msg--assistant">Thinking…</p>}
      </div>

      <form className="ai-chat-bar" onSubmit={onSubmit} noValidate aria-label="Message the assistant">
        {(inlineError || tooLong) && (
          <p className="error" role="alert">{tooLong ? `At most ${AI_LIMITS.maxInstructionChars} characters.` : inlineError}</p>
        )}
        <div className="ai-chat-input">
          <textarea
            aria-label="Message"
            placeholder="Message"
            value={text}
            rows={1}
            maxLength={AI_LIMITS.maxInstructionChars + 200}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
          />
          {pending ? (
            <button type="button" className="ai-chat-send" aria-label="Stop the answer" title="Stop the answer" onClick={assistant.cancel}><Icon name="stop" size={18} /></button>
          ) : (
            <button type="submit" className="ai-chat-send" aria-label="Send" title="Send" disabled={text.trim() === '' || tooLong}><Icon name="up" size={18} /></button>
          )}
        </div>
      </form>
    </section>
  );
}
