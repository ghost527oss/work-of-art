// @node: F17.11
// The Preview pop-up on Screen 5 (R10.1): the live Sandbox stage in a wide pop-up window. It is mounted only while
// open, so closing it unmounts the Sandbox and frees its frame; the Screen 5 scene pauses while it is open (F17.12).
import type { PreviewActions } from '../../hooks/usePreview';
import { SandboxPanel } from '../SandboxPanel';
import { SandboxPlaceholder } from '../SandboxPlaceholder';
import { PopupWindow } from '../screen3/PopupWindow';

export function PreviewPopup({ preview, onClose }: { preview?: PreviewActions; onClose(): void }) {
  return (
    <PopupWindow title="Preview" icon="eye" size="wide" className="s5-preview" onClose={onClose}>
      {preview ? <SandboxPanel preview={preview} variant="stage" /> : <SandboxPlaceholder />}
    </PopupWindow>
  );
}
