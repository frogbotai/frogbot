import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatPlatformAdapter } from '../../../../packages/ui/src/chat/adapter';
import { ChatShell } from '../../../../packages/ui/src/chat/chat-shell';
import { ChatPanel } from '../../../../packages/ui/src/chat/panel/chat-panel';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import { SidePanelBar } from '../../../../packages/ui/src/components/side-panel-bar';
import {
  type SidePanelContextValue,
  useSidePanel,
} from '../../../../packages/ui/src/components/side-panel-host';
import {
  type ChatRecordPanelProps,
  useChatPanelNav,
} from '../../../../packages/ui/src/exports/chat';

const adapter = {
  loadManifest: () => Promise.resolve({ agents: [], defaultAgent: 'support', transcribe: false }),
  readAttachment: () =>
    Promise.resolve({
      filename: 'notes.md',
      filesize: 5,
      mediaType: 'text/markdown',
      text: '# Hi',
    }),
} as unknown as ChatPlatformAdapter;

let panel: SidePanelContextValue;

function Capture() {
  panel = useSidePanel()!;

  return null;
}

function RecordView({ collection, id }: ChatRecordPanelProps) {
  const nav = useChatPanelNav();

  return (
    <>
      <SidePanelBar back={nav.back} menu={nav.opened} title={`${collection} ${id}`} />
      <p>{`Record ${collection} ${id}`}</p>
    </>
  );
}

describe('a record open in the chat panel', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ addEventListener: vi.fn(), matches: false, removeEventListener: vi.fn() })),
    );

    window.history.replaceState(null, '', '/admin/chats/1');
  });

  afterEach(() => vi.unstubAllGlobals());

  it('gives an app record panel the ••• list of opened items and the back link', async () => {
    render(
      <ChatProvider adapter={adapter} recordPanel={RecordView}>
        <ChatShell panel={<ChatPanel />}>
          <Capture />
        </ChatShell>
      </ChatProvider>,
    );

    await act(() => Promise.resolve());
    act(() => void panel.open({ id: 'notes', kind: 'asset', label: 'notes.md' }));

    act(
      () =>
        void panel.open({ id: 'posts/3', kind: 'record', label: 'Launch plan' }, { from: 'panel' }),
    );

    const region = screen.getByRole('complementary', { name: 'Chat panel' });

    expect(within(region).getByText('Record posts 3')).toBeTruthy();
    expect(panel.parent?.id).toBe('notes');
    expect(within(region).queryByRole('button', { name: 'More options' })).not.toBeNull();
    expect(within(region).queryByRole('button', { name: /notes\.md/ })).not.toBeNull();
  });
});
