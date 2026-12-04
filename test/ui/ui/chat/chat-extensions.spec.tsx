import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatPlatformAdapter } from '../../../../packages/ui/src/chat/adapter';
import { ChatShell } from '../../../../packages/ui/src/chat/chat-shell';
import {
  type ChatExtensions,
  ChatExtensionsProvider,
  useChatExtensions,
} from '../../../../packages/ui/src/chat/extensions';
import { ChatPanel } from '../../../../packages/ui/src/chat/panel/chat-panel';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import {
  type SidePanelContextValue,
  useSidePanel,
} from '../../../../packages/ui/src/components/side-panel-host';

let panel: SidePanelContextValue;

function Capture() {
  panel = useSidePanel()!;

  return null;
}

let seen: ChatExtensions = {};

function Read() {
  seen = useChatExtensions();

  return null;
}

describe('chat extensions', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ addEventListener: vi.fn(), matches: false, removeEventListener: vi.fn() })),
    );

    window.history.replaceState(null, '', '/admin/chats/1');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("saves an open attachment with the extension's saveFile and label", async () => {
    const user = userEvent.setup();
    const saveFile = vi.fn(() => Promise.resolve());
    const adapter = {
      loadManifest: () =>
        Promise.resolve({
          agents: [],
          defaultAgent: 'support',
          transcribe: false,
          files: { slug: 'files' },
        }),
      readAttachment: () =>
        Promise.resolve({
          filename: 'notes.md',
          filesize: 5,
          mediaType: 'text/markdown',
          text: '# Hi',
        }),
      saveFile,
    } as unknown as ChatPlatformAdapter;

    render(
      <ChatExtensionsProvider saveFile={saveFile} saveFileLabel="Save to Drive">
        <ChatProvider adapter={adapter}>
          <ChatShell panel={<ChatPanel />}>
            <Capture />
          </ChatShell>
        </ChatProvider>
      </ChatExtensionsProvider>,
    );

    await act(() => Promise.resolve());
    act(() => void panel.open({ id: '3', kind: 'asset', label: 'notes.md' }));

    const region = screen.getByRole('complementary', { name: 'Chat panel' });

    await within(region).findByRole('heading', { name: 'Hi' });
    await user.click(within(region).getByRole('button', { name: /more/i }));
    await user.click(await screen.findByRole('menuitem', { name: 'Save to Drive' }));

    await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(1));

    const [file] = saveFile.mock.calls[0] as unknown as [File];

    expect(file.name).toBe('notes.md');
    expect(await file.text()).toBe('# Hi');
  });

  it('adds up mention sources and lets the innermost saveFile win', () => {
    const outer = vi.fn(() => Promise.resolve());
    const inner = vi.fn(() => Promise.resolve());
    const a = { id: 'a', search: () => [] };
    const b = { id: 'b', search: () => [] };

    render(
      <ChatExtensionsProvider mentionSources={[a]} saveFile={outer} saveFileLabel="Outer">
        <ChatExtensionsProvider mentionSources={[b]} saveFile={inner} saveFileLabel="Save to Drive">
          <Read />
        </ChatExtensionsProvider>
      </ChatExtensionsProvider>,
    );

    expect(seen.mentionSources?.map(({ id }) => id)).toEqual(['a', 'b']);
    expect(seen.saveFile).toBe(inner);
    expect(seen.saveFileLabel).toBe('Save to Drive');
  });
});
