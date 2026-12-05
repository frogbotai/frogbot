import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ChatPlatformAdapter,
  StoredAttachment,
} from '../../../../packages/ui/src/chat/adapter';
import { ChatShell } from '../../../../packages/ui/src/chat/chat-shell';
import { renderFlagPart } from '../../../../packages/ui/src/chat/flag-parts';
import { MessagePart } from '../../../../packages/ui/src/chat/message-part';
import { ChatPanel } from '../../../../packages/ui/src/chat/panel/chat-panel';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import { SourceList } from '../../../../packages/ui/src/chat/source-list';
import {
  type SidePanelContextValue,
  useSidePanel,
} from '../../../../packages/ui/src/components/side-panel-host';
import type {
  ChatRecordPanelProps,
  FileViewer,
  FileViewerProps,
} from '../../../../packages/ui/src/exports/chat';

const files: Record<string, StoredAttachment> = {
  notes: { filename: 'notes.md', filesize: 20, mediaType: 'text/markdown', text: '# Launch notes' },
  sheet: {
    blob: new Blob([
      ['name,city', ...Array.from({ length: 1200 }, (_, index) => `n${index},"Paris, FR"`)].join(
        '\n',
      ),
    ]),
    filename: 'people.csv',
    filesize: 30_000,
    mediaType: 'text/csv',
  },
  fake: {
    blob: new Blob(['not a pdf']),
    filename: 'fake.pdf',
    filesize: 9,
    mediaType: 'application/pdf',
  },
  binary: {
    blob: new Blob([new Uint8Array([0, 1, 2, 0, 3])]),
    filename: 'data.bin',
    filesize: 5,
    mediaType: 'application/octet-stream',
  },
  code: { filename: 'app.ts', filesize: 12, mediaType: 'text/plain', text: 'const a = 1;' },
  custom: {
    blob: new Blob(['x']),
    filename: 'board.frog',
    filesize: 1,
    mediaType: 'application/x-frog',
  },
};

const adapter = {
  loadManifest: () => Promise.resolve({ agents: [], defaultAgent: 'support', transcribe: false }),
  readAttachment: (id: string | number) => Promise.resolve(files[String(id)]),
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

function renderChat(children: ReactNode) {
  return render(
    <ChatProvider adapter={adapter} fileViewers={fileViewers} recordPanel={RecordView}>
      <ChatShell panel={<ChatPanel />}>
        <Capture />
        {children}
      </ChatShell>
    </ChatProvider>,
  );
}

const reference = (id: string) => ({ type: 'file-reference', id, filename: files[id].filename });

const source = {
  type: 'source-document',
  sourceId: 'articles:12',
  mediaType: 'application/json',
  title: 'Refund policy',
  providerMetadata: { frogbot: { collection: 'articles', id: 12 } },
} as const;

function chatPanel() {
  return screen.getByRole('complementary', { name: 'Chat panel' });
}

async function openFile(id: string) {
  await act(() => Promise.resolve());
  act(() => void panel.open({ id, kind: 'file', label: files[id].filename }));

  return chatPanel();
}

describe('opening things in the chat panel', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ addEventListener: vi.fn(), matches: false, removeEventListener: vi.fn() })),
    );

    window.history.replaceState(null, '', '/admin/chats/1');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('opens a chat attachment in the panel and holds it in the URL', async () => {
    const user = userEvent.setup();

    renderChat(<MessagePart part={reference('notes')} />);

    await user.click(await screen.findByRole('button', { name: 'Open notes.md' }));

    expect(window.location.search).toBe('?panel=file:asset:notes');
    expect(await within(chatPanel()).findByRole('heading', { name: 'Launch notes' })).toBeTruthy();
  });

  it("reads a file entry's asset pointer and refuses another store's", async () => {
    const read = vi.spyOn(adapter, 'readAttachment');

    window.history.replaceState(null, '', '/admin/chats/1?panel=file%3Aasset%3Anotes');

    const first = renderChat(null);

    expect(await within(chatPanel()).findByRole('heading', { name: 'Launch notes' })).toBeTruthy();
    expect(read).toHaveBeenLastCalledWith('notes', expect.anything());

    first.unmount();
    read.mockClear();
    window.history.replaceState(null, '', '/admin/chats/1?panel=file%3Afile%3Anotes');
    renderChat(null);

    expect(await within(chatPanel()).findByText("This file couldn't be loaded.")).toBeTruthy();
    expect(read).not.toHaveBeenCalled();
  });

  it("opens a tool's record source in the panel, not on another page", async () => {
    const user = userEvent.setup();

    render(
      <ChatProvider
        adapter={adapter}
        recordPanel={RecordView}
        sourceHref={({ collection, id }) => `/admin/collections/${collection}/${id}`}
      >
        <ChatShell panel={<ChatPanel />}>
          <SourceList parts={[source]} />
        </ChatShell>
      </ChatProvider>,
    );

    const link = screen.getByRole('link', { name: 'Refund policy' });

    expect(link.getAttribute('href')).toBe('/admin/collections/articles/12');

    await user.click(link);

    expect(window.location.pathname).toBe('/admin/chats/1');
    expect(window.location.search).toBe('?panel=record:articles/12');
    expect(within(chatPanel()).getByText('Record articles 12')).toBeTruthy();
  });

  it('opens a record source with no link as a button', () => {
    renderChat(<SourceList parts={[source]} />);

    const button = screen.getByRole('button', { name: 'Refund policy' });

    fireEvent.click(button);

    expect(within(chatPanel()).getByText('Record articles 12')).toBeTruthy();
  });

  it('opens a pasted text in the panel, kept out of the URL', async () => {
    const user = userEvent.setup();

    renderChat(renderFlagPart({ type: 'data-paste', data: { text: 'pasted words' } } as never));

    await user.click(screen.getByRole('button', { name: 'Open Pasted text' }));

    expect(await within(chatPanel()).findByText('pasted words')).toBeTruthy();
    expect(window.location.search).toBe('');
  });

  it('shows a CSV as a table that draws only the rows in view, and counts them all', async () => {
    renderChat(null);

    const region = await openFile('sheet');

    expect(await within(region).findByRole('columnheader', { name: 'city' })).toBeTruthy();

    await waitFor(() =>
      expect(within(region).getByRole('note').textContent).toBe('1,200 rows · 2 columns'),
    );

    const drawn = within(region).getAllByRole('cell', { name: 'Paris, FR' }).length;

    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThan(100);
  });

  it('shows code from a file stored as plain text', async () => {
    renderChat(null);

    const region = await openFile('code');

    await waitFor(() => expect(region.querySelector('code')?.textContent).toBe('const a = 1;'));
  });

  it("runs a viewer's check on the first bytes before it loads", async () => {
    renderChat(null);

    const region = await openFile('fake');

    expect(await within(region).findByText("This file isn't a readable PDF.")).toBeTruthy();
  });

  it('says when no viewer takes a file', async () => {
    renderChat(null);

    const region = await openFile('binary');

    expect(
      await within(region).findByText(
        "There's no preview for this file type. Download it to open it.",
      ),
    ).toBeTruthy();
  });

  it("tries the app's viewers first", async () => {
    renderChat(null);

    const region = await openFile('custom');

    expect(await within(region).findByText('Frog board board.frog')).toBeTruthy();
  });

  it('names a file reopened from the URL by its stored name', async () => {
    window.history.replaceState(null, '', '/admin/chats/1?panel=file%3Anotes');

    renderChat(null);

    await waitFor(() => expect(panel.entry?.label).toBe('notes.md'));
  });

  it('opens a record link in an answer in the panel', async () => {
    const user = userEvent.setup();

    render(
      <ChatProvider
        adapter={adapter}
        recordFromHref={(href) => {
          const match = /^\/admin\/collections\/([^/]+)\/([^/]+)$/.exec(href);

          return match ? { collection: match[1], id: match[2] } : undefined;
        }}
        recordPanel={RecordView}
      >
        <ChatShell panel={<ChatPanel />}>
          <Capture />
          <MessagePart
            part={{ type: 'text', text: 'See [the plan](/admin/collections/posts/3).' }}
            role="assistant"
          />
        </ChatShell>
      </ChatProvider>,
    );

    await user.click(await screen.findByRole('link', { name: 'the plan' }));

    expect(panel.entry).toMatchObject({ id: 'posts/3', kind: 'record', label: 'the plan' });
    expect(within(chatPanel()).getByText('Record posts 3')).toBeTruthy();
  });

  it('lists what this chat opened in the ••• menu', async () => {
    const user = userEvent.setup();

    renderChat(null);
    await openFile('notes');
    await openFile('code');

    await user.click(within(chatPanel()).getByRole('button', { name: 'More options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'notes.md' }));

    expect(panel.entry?.id).toBe('notes');
    expect(await within(chatPanel()).findByRole('heading', { name: 'Launch notes' })).toBeTruthy();
  });
});
