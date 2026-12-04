// @node: F3.3
// @node: F16.4 (icon buttons with hover help, an optional tab strip, a body that scrolls inside itself)
// The frame around the open panel: an optional tab strip, the title, and Collapse / Expand, Wide / Narrow, and
// Close as round icons. Props only. The body stays in the page (with the `hidden` attribute) when the panel is
// collapsed or closed, so nothing inside it (such as the AI form) is unmounted.
import type { ReactNode } from 'react';
import type { PanelWidth } from '../store/layoutSlice';
import { IconButton } from './screen3/IconButton';

export interface PanelFrameProps {
  title: string;
  /** False when no panel is open: the whole frame is hidden but still rendered. */
  open: boolean;
  collapsed: boolean;
  width: PanelWidth;
  onToggleCollapsed(): void;
  onToggleWidth(): void;
  onClose(): void;
  /** Icon tabs shown at the top of the frame (Screen 3: Project and Edit, only while one of those two is open). */
  tabs?: ReactNode;
  /** Phase 5 C5: something small beside the title (the AI status dot). */
  titleExtra?: ReactNode;
  /** Phase 5 C4: the AI Chat body does not scroll as a whole (its message list does). */
  fixedBody?: boolean;
  children?: ReactNode;
}

export function PanelFrame({ title, open, collapsed, width, onToggleCollapsed, onToggleWidth, onClose, tabs, titleExtra, fixedBody, children }: PanelFrameProps) {
  const classes = ['shell-panel', 's3-panel', width === 'wide' ? 'panel-wide' : 'panel-narrow'];
  if (collapsed) classes.push('panel-collapsed');
  return (
    <aside className={classes.join(' ')} aria-label={title} hidden={!open}>
      <div className="panel-header s3-panel-head">
        {!collapsed && tabs}
        {!collapsed && <h2>{title}</h2>}
        {!collapsed && titleExtra}
        {/* One toggle button that keeps its place in the tree, so keyboard focus stays on it when the panel collapses or expands. */}
        <IconButton
          icon={collapsed ? 'expand' : 'collapse'}
          size="sm"
          label={collapsed ? `Expand ${title}` : 'Collapse'}
          hint={collapsed ? `Open ${title} again` : 'Fold the panel away'}
          onClick={onToggleCollapsed}
        />
        {!collapsed && (
          <>
            <IconButton icon="widen" size="sm" label={width === 'narrow' ? 'Wide' : 'Narrow'} hint={width === 'narrow' ? 'Make wider' : 'Make narrower'} onClick={onToggleWidth} />
            <IconButton icon="close" size="sm" label="Close" hint="Close" onClick={onClose} />
          </>
        )}
      </div>
      <div className={fixedBody ? 'panel-body s3-panel-body s3-panel-body--fixed' : 'panel-body s3-panel-body'} hidden={collapsed}>
        {children}
      </div>
    </aside>
  );
}
