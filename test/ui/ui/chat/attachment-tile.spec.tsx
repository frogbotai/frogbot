import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatPlatformAdapter } from '../../../../packages/ui/src/chat/adapter';
import { ChatShell } from '../../../../packages/ui/src/chat/chat-shell';
import { MessagePart } from '../../../../packages/ui/src/chat/message-part';
import { ChatPanel } from '../../../../packages/ui/src/chat/panel/chat-panel';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import { createRestChatAdapter } from '../../../../packages/ui/src/chat/rest/adapter';

const crossOrigin = 'https://frogbot.example/api';

type Asset = { filename: string; mimeType: string; filesize?: number };

const pdf: Asset = { filename: 'report.pdf', mimeType: 'application/pdf', filesize: 11_200_000 };
const photo: Asset = { filename: 'photo one.png', mimeType: 'image/png', filesize: 3_000_000 };
const pdfCheck = '/assets/file/report.pdf bytes=0-0';

function setup({
  apiBase = '/api',
  asset,
  file = () => new Response('bytes'),
  headers,
}: {
  apiBase?: string;
  asset: Asset;
  file?: () => Response | Promise<Response>;
  headers?: HeadersInit;
}) {
  const reads: string[] = [];
  const fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const path = String(input).slice(apiBase.length);

    if (path === '/frogbot') {
      return Promise.resolve(
        Response.json({
          ai: { transcribe: false, speak: false },
          chat: { enabled: true, assetsSlug: 'assets' },
          agents: [],
        }),
      );
    }

    if (path === '/agents') return Promise.resolve(Response.json({ agents: [] }));

    const range = new Headers(init?.headers).get('range');

    reads.push(range ? `${path} ${range}` : path);

    return Promise.resolve(
      path.startsWith('/assets/file/') ? file() : Response.json({ id: 'a', ...asset }),
    );
  });

  return { adapter: createRestChatAdapter({ apiBase, fetch, headers }), reads };
}

function show({
  adapter,
  asset,
  panel = true,
}: {
  adapter: ChatPlatformAdapter;
  asset: Asset;
  panel?: boolean;
}) {
  const part = {
    type: 'file-reference',
    id: 'a',
    filename: asset.filename,
    mediaType: asset.mimeType,
  };

  const message = <MessagePart role="user" part={part} />;

  return render(
    <ChatProvider adapter={adapter}>
      {panel ? <ChatShell panel={<ChatPanel />}>{message}</ChatShell> : message}
    </ChatProvider>,
  );
}

describe('attachment tiles', () => {
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:chat-asset');
  const revokeObjectURL = vi.fn();

  beforeEach(() => {
    createObjectURL.mockClear();
    revokeObjectURL.mockClear();
    window.history.replaceState(null, '', '/admin/chats/1');

    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ addEventListener: vi.fn(), matches: false, removeEventListener: vi.fn() })),
    );

    vi.stubGlobal(
      'URL',
      class extends URL {
        static createObjectURL = createObjectURL;
        static revokeObjectURL = revokeObjectURL;
      },
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it.each([
    { apiBase: '/api', headers: undefined },
    { apiBase: crossOrigin, headers: { Authorization: 'Bearer session' } },
  ])('draws a PDF tile from $apiBase without its bytes until it is opened', async (options) => {
    const user = userEvent.setup();
    const { adapter, reads } = setup({ ...options, asset: pdf });

    show({ adapter, asset: pdf });

    const card = await screen.findByRole('group', { name: 'report.pdf, PDF, ready' });

    expect(within(card).getByText('Large file')).toBeTruthy();
    expect(reads).toEqual(['/assets/a?depth=0', pdfCheck]);

    await user.click(screen.getByRole('button', { name: 'Open report.pdf' }));

    await waitFor(() => expect(reads).toContain('/assets/file/report.pdf'));
  });

  it('says so in the panel when a PDF is gone by the time it is opened', async () => {
    const user = userEvent.setup();
    let gone = false;
    const { adapter } = setup({
      asset: pdf,
      file: () =>
        gone ? Response.json({ message: 'Gone' }, { status: 500 }) : new Response('bytes'),
    });

    show({ adapter, asset: pdf });

    const open = await screen.findByRole('button', { name: 'Open report.pdf' });

    gone = true;

    await user.click(open);

    expect(await screen.findByText("This file couldn't be loaded.")).toBeTruthy();
  });

  it('downloads a PDF for its link when no panel can open it', async () => {
    const { adapter, reads } = setup({ asset: pdf });

    show({ adapter, asset: pdf, panel: false });

    const link = await screen.findByRole('link', { name: 'report.pdf' });

    expect(link.getAttribute('href')).toBe('blob:chat-asset');
    expect(link.getAttribute('download')).toBe('report.pdf');
    expect(reads.at(-1)).toBe('/assets/file/report.pdf');
  });

  it('shows a PDF whose file is gone as unavailable', async () => {
    const { adapter } = setup({
      asset: pdf,
      file: () => Response.json({ message: 'Not Found' }, { status: 404 }),
    });

    show({ adapter, asset: pdf });

    expect(await screen.findByRole('group', { name: 'report.pdf, unavailable' })).toBeTruthy();
  });

  it('does not download a PDF when the chat closes during its check', async () => {
    const controller = new AbortController();
    const { adapter, reads } = setup({
      asset: pdf,
      file: () => {
        controller.abort();

        return Promise.reject(new Error('Aborted'));
      },
    });

    await expect(adapter.readAttachment?.('a', { signal: controller.signal })).rejects.toThrow();
    expect(reads).toEqual(['/assets/a?depth=0', pdfCheck]);
  });

  it('still reads a file of an unknown type to find its text', async () => {
    const asset = { filename: 'notes.xyz', mimeType: 'application/x-odd' };
    const { adapter, reads } = setup({ asset, file: () => new Response('odd but readable') });

    show({ adapter, asset });

    expect(await screen.findByText('odd but readable')).toBeTruthy();
    expect(reads).toEqual(['/assets/a?depth=0', '/assets/file/notes.xyz']);
  });

  it('asks an app’s own adapter for an image’s bytes when it returned only details', async () => {
    const { adapter } = setup({ asset: photo });
    const blob = new Blob(['own'], { type: 'image/png' });
    const details = { filename: photo.filename, mediaType: photo.mimeType };
    const readAttachment = vi.fn<NonNullable<ChatPlatformAdapter['readAttachment']>>(
      (_id, { as }) => Promise.resolve(as === 'blob' ? { ...details, blob } : details),
    );

    const { unmount } = show({ adapter: { ...adapter, readAttachment }, asset: photo });
    const image = await screen.findByRole('img', { name: 'photo one.png' });

    expect(image.getAttribute('src')).toBe('blob:chat-asset');
    expect(createObjectURL).toHaveBeenCalledWith(blob);

    unmount();

    expect(revokeObjectURL).toHaveBeenCalledWith('blob:chat-asset');
  });
});
