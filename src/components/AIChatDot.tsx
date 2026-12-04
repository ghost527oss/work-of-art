// @node: F11.10
// Phase 5 C5: the status dot beside the AI Chat title. It reads the same status as the chat's own status row (live key set
// and accepted: green; offline, no key or key not accepted: red; checking: grey), so the two always agree.
import { chatStatusFor } from '../engine/aiNotes';
import { useAssistantUi, type AssistantActions } from '../hooks/useAssistant';
import { useStudioStore } from '../store/useStudioStore';
import { rejectedProvider } from './AIAssistantPanel';
import { AIStatusDot } from './AIStatusDot';

export function AIChatDot({ assistant }: { assistant: AssistantActions }) {
  const status = useAssistantUi(assistant).status;
  const meta = useStudioStore((s) => s.ai.result?.meta);
  const s = chatStatusFor(status, rejectedProvider(meta));
  return <AIStatusDot state={s.state} label={s.label} />;
}
