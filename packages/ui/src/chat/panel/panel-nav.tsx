'use client';

import type { ReactNode } from 'react';

import { DropdownMenuLabel } from '../../components/dropdown-menu.js';
import { type SidePanelBarBack, SidePanelMenuItem } from '../../components/side-panel-bar.js';
import { useSidePanel } from '../../components/side-panel-host.js';
import FileIcon from '../../icons/icons/FileIcon.js';

/**
 * The chat panel's back link and the ••• menu items for everything else opened in the chat, under
 * an "Opened in this chat" label. Put a separator before them when the menu has actions too.
 */
export type ChatPanelNav = { back?: SidePanelBarBack; opened?: ReactNode };

/**
 * The back link and opened items for a bar that the panel's content draws itself, such as the
 * record panel's: pass `back` to `SidePanelBar` and put `opened` in its ••• menu.
 */
export function useChatPanelNav(): ChatPanelNav {
  const panel = useSidePanel();
  const entry = panel?.entry;

  if (!panel || !entry) return {};

  const others = panel.opened.filter(
    (item) => (item.kind !== entry.kind || item.id !== entry.id) && !item.id.startsWith('call:'),
  );

  return {
    back: panel.parent ? { label: panel.parent.label, onBack: panel.back } : undefined,
    opened: others.length ? (
      <>
        <DropdownMenuLabel>Opened in this chat</DropdownMenuLabel>
        {others.map((item) => (
          <SidePanelMenuItem key={`${item.kind}:${item.id}`} onSelect={() => panel.open(item)}>
            {item.kind === 'asset' ? <FileIcon aria-hidden size={16} /> : null}
            {item.label}
          </SidePanelMenuItem>
        ))}
      </>
    ) : undefined,
  };
}
