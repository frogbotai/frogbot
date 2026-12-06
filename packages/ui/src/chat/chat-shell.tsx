import type { ReactNode } from 'react';

import { EnsureSidePanel, SidePanelHost } from '../components/side-panel-host.js';

export type ChatShellProps = {
  children: ReactNode;
  sidebar?: ReactNode;
  /** What the side panel shows while an entry is open; `Chat` passes `ChatPanel` by default. */
  panel?: ReactNode;
  className?: string;
};

/**
 * The chat's frame: the history sidebar, the conversation, and the side panel beside it. It
 * provides a `SidePanelProvider` unless one is already above it.
 */
export function ChatShell({ children, className, panel, sidebar }: ChatShellProps) {
  return (
    <EnsureSidePanel>
      <div className={`fb-chat-shell${className ? ` ${className}` : ''}`}>
        {sidebar && <aside className="fb-chat-shell__sidebar">{sidebar}</aside>}
        <main className="fb-chat-shell__main">{children}</main>
        {panel ? <SidePanelHost label="Chat panel">{panel}</SidePanelHost> : null}
      </div>
    </EnsureSidePanel>
  );
}
