// @node: F3.3
// @node: F16.4 (round custom-icon buttons with hover help; Settings first, then Edit, History, Save, AI Chat, Log, Journal, Skeleton Crew)
// The rounded vertical toolbar on the far right edge of the Studio screen. Props only: no store access.
// Panel buttons carry aria-pressed and a data-panel id (focus returns to them when a panel closes). Settings opens
// a pop-up window and Skeleton Crew goes to Screen 4, so neither has aria-pressed.
import type { PanelId } from '../store/layoutSlice';
import { IconButton } from './screen3/IconButton';
import type { IconName } from './screen3/icons';

export interface ToolbarPanel { id: PanelId; label: string; icon: IconName; hint: string }

/** The panel buttons, in toolbar order. AI Chat, Log and Journal come after the divider. */
export const TOOLBAR_PANELS: ReadonlyArray<ToolbarPanel> = [
  { id: 'edit', label: 'Edit', icon: 'palette', hint: 'Edit' },
  { id: 'history', label: 'History', icon: 'clock', hint: 'History of changes' },
  { id: 'save', label: 'Save', icon: 'download', hint: 'Save and download' },
  { id: 'ai', label: 'AI Chat', icon: 'bot', hint: 'AI chat' },
  { id: 'log', label: 'Log', icon: 'notebook', hint: 'Log' },
  { id: 'journal', label: 'Journal', icon: 'book', hint: 'Journal' },
];

/** The first three panels sit above the divider. */
const UPPER = 3;

export const SKELETON_LABEL = 'Skeleton Crew';
export const SETTINGS_LABEL = 'Settings';

export interface StudioToolbarProps {
  openPanel: PanelId | null;
  onTogglePanel(id: PanelId): void;
  onSkeleton(): void;
  /** Shows the Settings button when given. */
  onSettings?(): void;
}

export function StudioToolbar({ openPanel, onTogglePanel, onSkeleton, onSettings }: StudioToolbarProps) {
  const button = ({ id, label, icon, hint }: ToolbarPanel) => (
    <IconButton key={id} icon={icon} label={label} hint={hint} data-panel={id} pressed={openPanel === id} onClick={() => onTogglePanel(id)} />
  );
  return (
    <nav className="toolbar s3-toolbar" aria-label="Studio tools">
      {onSettings && <IconButton icon="settings" label={SETTINGS_LABEL} hint="Settings" data-settings="" onClick={onSettings} />}
      {TOOLBAR_PANELS.slice(0, UPPER).map(button)}
      <span className="s3-toolbar-divider" aria-hidden="true" />
      {TOOLBAR_PANELS.slice(UPPER).map(button)}
      <IconButton icon="skull" label={SKELETON_LABEL} hint="Skeleton Crew" data-crew="" onClick={onSkeleton} />
    </nav>
  );
}
