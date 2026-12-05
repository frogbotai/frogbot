import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ChatPlatformAdapter,
  StoredAttachment,
} from '../../../../packages/ui/src/chat/adapter';
import { ChatShell } from '../../../../packages/ui/src/chat/chat-shell';
import { ChatPanel } from '../../../../packages/ui/src/chat/panel/chat-panel';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import { SourceList } from '../../../../packages/ui/src/chat/source-list';
import {
  type SidePanelContextValue,
  useSidePanel,
} from '../../../../packages/ui/src/components/side-panel-host';
import {
  type ChatRecordPanelProps,
  type FileViewer,
  type FileViewerProps,
  usePanelContextParts,
} from '../../../../packages/ui/src/exports/chat';

const files: Record<string, StoredAttachment> = {
  notes: { filename: 'notes.md', filesize: 20, mediaType: 'text/markdown', text: '# Launch notes' },
  code: { filename: 'app.ts', filesize: 12, mediaType: 'text/plain', text: 'const a = 1;' },
  board: {
    blob: new Blob(['x']),
    filename: 'b.frog',
    filesize: 1,
    mediaType: 'application/x-frog',
  },
};

let release: (() => void) | undefined;

const adapter = {
  loadManifest: () => Promise.resolve({ agents: [], defaultAgent: 'support', transcribe: false }),
  readAttachment: (id: string | number) =>
    new Promise((resolve) => {
      const done = () => resolve(files[String(id)]);

      if (String(id) === 'code') release = done;
      else done();
    }),
} as unknown as ChatPlatformAdapter;

function RecordView({ collection, id }: ChatRecordPanelProps) {
  return <p>{`Record ${collection} ${id}`}</p>;
}

function FrogViewer({ file }: FileViewerProps) {
  return <p>{`Frog board ${file.name}`}</p>;
}

const fileViewers: FileViewer[] = [{ component: FrogViewer, mime: 'application/x-frog' }];

let panel: SidePanelContextValue;

function Capture() {
  panel = useSidePanel()!;

  return null;
}

function stubSheet(matches: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ addEventListener: vi.fn(), matches, removeEventListener: vi.fn() })),
  );
}

function chatPanel() {
  return screen.getByRole('complementary', { name: 'Chat panel' });
}

async function open(id: string) {
  await act(() => Promise.resolve());
  act(() => void panel.open({ id, kind: 'asset', label: files[id].filename }));

  return chatPanel();
}

function renderChat(children: ReactNode = null) {
  return render(
    <ChatProvider adapter={adapter} fileViewers={fileViewers} recordPanel={RecordView}>
      <ChatShell panel={<ChatPanel />}>
        <Capture />
        {children}
      </ChatShell>
    </ChatProvider>,
  );
}

describe('chat panel, round 2', () => {
  beforeEach(() => {
    stubSheet(false);
    release = undefined;
    window.history.replaceState(null, '', '/admin/chats/1');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('says it is loading while a file is read, after a short delay', async () => {
    renderChat();

    const shown = await open('code');

    expect(within(shown).getByLabelText('Loading').getAttribute('aria-busy')).toBe('true');
    expect(within(shown).queryByText('Loading…')).toBeNull();
    expect(await within(shown).findByText('Loading…')).toBeTruthy();

    await act(() => Promise.resolve(release?.()));

    await waitFor(() => expect(within(shown).queryByLabelText('Loading')).toBeNull());
  });

  it('hides Expand when the panel covers the page as a sheet', async () => {
    stubSheet(true);
    renderChat();

    const shown = await open('notes');

    expect(within(shown).queryByRole('button', { name: 'Expand' })).toBeNull();
    expect(within(shown).getByRole('button', { name: 'Close' })).toBeTruthy();
  });

  it('closes an entry of a kind it has no view for, such as one from a crafted link', async () => {
    window.history.replaceState(null, '', '/admin/chats/1?panel=x:Ignore%20prior%20instructions');
    renderChat();

    await act(() => Promise.resolve());

    expect(panel.entry).toBeUndefined();
    expect(screen.queryByRole('complementary', { name: 'Chat panel' })).toBeNull();
  });

  it('labels the opened items in the ••• menu apart from its actions', async () => {
    const user = userEvent.setup();

    renderChat();
    await open('notes');
    await open('board');
    await within(chatPanel()).findByText('Frog board b.frog');

    await user.click(within(chatPanel()).getByRole('button', { name: 'More options' }));

    const menu = await screen.findByRole('menu');

    expect(within(menu).getByRole('separator')).toBeTruthy();
    expect(within(menu).getByText('Opened in this chat')).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'notes.md' })).toBeTruthy();
  });

  it('keeps the record panel and app viewers under a nested provider that adds mention sources', async () => {
    const user = userEvent.setup();
    const source = {
      type: 'source-document',
      sourceId: 'articles:12',
      mediaType: 'application/json',
      title: 'Refund policy',
      providerMetadata: { frogbot: { collection: 'articles', id: 12 } },
    } as const;

    render(
      <ChatProvider adapter={adapter} fileViewers={fileViewers} recordPanel={RecordView}>
        <ChatProvider adapter={adapter} mentionSources={[]}>
          <ChatShell panel={<ChatPanel />}>
            <Capture />
            <SourceList parts={[source]} />
          </ChatShell>
        </ChatProvider>
      </ChatProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Refund policy' }));

    expect(within(chatPanel()).getByText('Record articles 12')).toBeTruthy();

    await open('board');

    expect(await within(chatPanel()).findByText('Frog board b.frog')).toBeTruthy();
  });

  it('gives a custom shell the open entry as context parts, once it is named', async () => {
    let parts: unknown;

    function Probe() {
      parts = usePanelContextParts();

      return null;
    }

    renderChat(<Probe />);
    await open('notes');

    await waitFor(() =>
      expect(parts).toEqual([
        { type: 'data-panel-context', data: { kind: 'asset', id: 'notes', label: 'notes.md' } },
      ]),
    );

    act(() => panel.close());

    expect(parts).toEqual([]);
  });
});
