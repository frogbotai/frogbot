import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatPlatformAdapter } from '../../../../packages/ui/src/chat/adapter';
import { ChatShell } from '../../../../packages/ui/src/chat/chat-shell';
import { ChatPanel } from '../../../../packages/ui/src/chat/panel/chat-panel';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import {
  type SidePanelContextValue,
  useSidePanel,
} from '../../../../packages/ui/src/components/side-panel-host';

vi.mock('../../../../packages/ui/src/chat/panel/copy-image', () => ({
  canCopyImage: () => true,
  copyImage: () => Promise.resolve(),
}));

let panel: SidePanelContextValue;

function Capture() {
  panel = useSidePanel()!;

  return null;
}

function renderPanel(saveFile: () => Promise<void>) {
  const adapter = {
    loadManifest: () =>
      Promise.resolve({ agents: [], defaultAgent: 'support', transcribe: false, files: true }),
    readAttachment: ({ id }: { id: string }) =>
      Promise.resolve({
        blob: new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' }),
        filename: `${id}.png`,
        filesize: 4,
        mediaType: 'image/png',
      }),
    saveFile,
  } as unknown as ChatPlatformAdapter;

  render(
    <ChatProvider adapter={adapter}>
      <ChatShell panel={<ChatPanel />}>
        <Capture />
      </ChatShell>
    </ChatProvider>,
  );
}

const region = () => screen.getByRole('complementary', { name: 'Chat panel' });

async function choose(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await within(region()).findByRole('button', { name: /more/i }));
  await user.click(await screen.findByRole('menuitem', { name }));
}

describe('the save line of an open file', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ addEventListener: vi.fn(), matches: false, removeEventListener: vi.fn() })),
    );

    vi.stubGlobal(
      'URL',
      class extends URL {
        static createObjectURL = () => 'blob:x';
        static revokeObjectURL = () => undefined;
      },
    );

    window.history.replaceState(null, '', '/admin/chats/1');
  });

  afterEach(() => vi.unstubAllGlobals());

  it("doesn't show one file's save line on another file", async () => {
    const user = userEvent.setup();

    renderPanel(() => Promise.resolve());
    await act(() => Promise.resolve());
    act(() => void panel.open({ id: 'a', kind: 'asset', label: 'a.png' }));
    await choose(user, 'Save to Files');

    expect(await within(region()).findByText('Saved a.png.')).toBeTruthy();

    act(() => void panel.open({ id: 'b', kind: 'asset', label: 'b.png' }));
    await within(region()).findByRole('button', { name: /more/i });
    await within(region()).findByRole('img', { name: 'b.png' });

    expect(within(region()).queryByText('Saved a.png.')).toBeNull();
  });

  it('keeps a failed save for when the person opens its file again', async () => {
    const user = userEvent.setup();
    const refuse = vi.fn<(error: Error) => void>();

    renderPanel(() => new Promise<void>((_resolve, reject) => refuse.mockImplementation(reject)));

    await act(() => Promise.resolve());
    act(() => void panel.open({ id: 'a', kind: 'asset', label: 'a.png' }));
    await choose(user, 'Save to Files');
    act(() => void panel.open({ id: 'b', kind: 'asset', label: 'b.png' }));
    await within(region()).findByRole('img', { name: 'b.png' });

    vi.useFakeTimers();
    refuse(new Error('Forbidden'));
    await act(() => Promise.resolve());
    await act(() => vi.advanceTimersByTimeAsync(5000));
    vi.useRealTimers();

    act(() => void panel.open({ id: 'a', kind: 'asset', label: 'a.png' }));

    expect(await within(region()).findByText("Couldn't save a.png.")).toBeTruthy();
  });

  it('says that a save failed after the person copied the image meanwhile', async () => {
    const user = userEvent.setup();
    const refuse = vi.fn<(error: Error) => void>();

    renderPanel(() => new Promise<void>((_resolve, reject) => refuse.mockImplementation(reject)));

    await act(() => Promise.resolve());
    act(() => void panel.open({ id: 'a', kind: 'asset', label: 'a.png' }));
    await choose(user, 'Save to Files');
    await choose(user, 'Copy image');

    expect(await within(region()).findByText('Copied image.')).toBeTruthy();

    refuse(new Error('Forbidden'));

    expect(await within(region()).findByText("Couldn't save a.png.")).toBeTruthy();
  });
});
