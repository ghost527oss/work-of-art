// @node: F16.5
// What the Sandbox stage shows when there is no live app to show: the "Sandbox Preview" picture from the
// reference, one short line, and at most one icon. Nothing else sits on the stage.
import { IconButton } from './IconButton';
import { Icon } from './icons';

export function SandboxEmpty({ failed, source, onRetry, onOpenCode }: { failed?: boolean; source?: boolean; onRetry?(): void; onOpenCode?(): void }) {
  return (
    <div className="s3-empty" role="status">
      <Icon name={failed ? 'warning' : 'window'} size={72} className="s3-empty-icon" />
      <p className="s3-empty-title">{failed ? 'The preview did not build' : 'Sandbox Preview'}</p>
      <p className="s3-empty-line">{failed ? 'Try again in a moment.' : source ? 'This project has no page to show. Its code is in Code files.' : 'Your project will appear here'}</p>
      {failed && onRetry && <IconButton icon="refresh" label="Try again" onClick={onRetry} />}
      {!failed && source && onOpenCode && <IconButton icon="code" label="Code files" hint="Open the code files" onClick={onOpenCode} />}
    </div>
  );
}
