import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatPlatformAdapter } from '../../../../packages/ui/src/chat/adapter';
import { ChatShell } from '../../../../packages/ui/src/chat/chat-shell';
import { MessagePart } from '../../../../packages/ui/src/chat/message-part';
import { ChatPanel } from '../../../../packages/ui/src/chat/panel/chat-panel';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import { createRestChatAdapter } from '../../../../packages/ui/src/chat/rest/adapter';

const updatedAt = '2026-12-26T10:00:00.000Z';
const crossOrigin = 'https://frogbot.example/api';

type Asset = { filename: string; mimeType: string; filesize?: number };

const pdf: Asset = { filename: 'report.pdf', mimeType: 'application/pdf', filesize: 11_200_000 };
const photo: Asset = { filename: 'photo one.png', mimeType: 'image/png', filesize: 3_000_000 };
const photoPath = '/assets/file/photo%20one.png';
const photoURL = `/api${photoPath}?${encodeURIComponent(updatedAt)}`;

const images: { src: string }[] = [];
let imageResult: 'load' | 'error' | 'wait' = 'load';

class FakeImage {
  onload?: () => void;
  onerror?: () => void;
  #src = '';

  constructor() {
    images.push(this);
  }

  get src() {
    return this.#src;
  }

  set src(value: string) {
    this.#src = value;

    if (!value || imageResult === 'wait') return;

    queueMicrotask(() => (imageResult === 'load' ? this.onload?.() : this.onerror?.()));
  }
}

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
  const fetch = vi.fn((input: RequestInfo | URL): Promise<Response> => {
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

    reads.push(path);

    return Promise.resolve(
      path.startsWith('/assets/file/') ? file() : Response.json({ id: 'a', updatedAt, ...asset }),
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
    images.length = 0;
    imageResult = 'load';
    createObjectURL.mockClear();
    revokeObjectURL.mockClear();
    window.history.replaceState(null, '', '/admin/chats/1');

    vi.stubGlobal('Image', FakeImage);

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
    expect(reads).toEqual(['/assets/a?depth=0']);

    await user.click(screen.getByRole('button', { name: 'Open report.pdf' }));

    await waitFor(() => expect(reads).toContain('/assets/file/report.pdf'));
  });

  it('says so in the panel when a PDF is gone by the time it is opened', async () => {
    const user = userEvent.setup();
    const { adapter } = setup({
      asset: pdf,
      file: () => Response.json({ message: 'Gone' }, { status: 500 }),
    });

    show({ adapter, asset: pdf });

    await user.click(await screen.findByRole('button', { name: 'Open report.pdf' }));

    expect(await screen.findByText("This file couldn't be loaded.")).toBeTruthy();
  });

  it('links a PDF to its file when no panel can open it', async () => {
    const { adapter, reads } = setup({ asset: pdf });

    show({ adapter, asset: pdf, panel: false });

    const link = await screen.findByRole('link', { name: 'report.pdf' });

    expect(link.getAttribute('href')).toBe(
      `/api/assets/file/report.pdf?${encodeURIComponent(updatedAt)}`,
    );
    expect(link.getAttribute('download')).toBe('report.pdf');
    expect(reads).toEqual(['/assets/a?depth=0']);
  });

  it('downloads a PDF for its link when the link could not carry the sign-in', async () => {
    const { adapter } = setup({
      apiBase: crossOrigin,
      asset: pdf,
      headers: { Authorization: 'Bearer session' },
    });

    show({ adapter, asset: pdf, panel: false });

    const link = await screen.findByRole('link', { name: 'report.pdf' });

    expect(link.getAttribute('href')).toBe('blob:chat-asset');
  });

  it('shows an image by its URL once it has loaded', async () => {
    const { adapter, reads } = setup({ asset: photo });

    show({ adapter, asset: photo });

    const image = await screen.findByRole('img', { name: 'photo one.png' });

    expect(image.getAttribute('src')).toBe(photoURL);
    expect(images.map(({ src }) => src)).toEqual([photoURL]);
    expect(reads).toEqual(['/assets/a?depth=0']);
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it.each([
    { apiBase: crossOrigin, headers: undefined },
    { apiBase: '/api', headers: { Authorization: 'Bearer session' } },
  ])('fetches an image whose URL cannot carry the sign-in: $apiBase', async (options) => {
    const { adapter } = setup({ ...options, asset: photo });
    const { unmount } = show({ adapter, asset: photo });

    const image = await screen.findByRole('img', { name: 'photo one.png' });

    expect(image.getAttribute('src')).toBe('blob:chat-asset');
    expect(images).toEqual([]);

    unmount();

    expect(revokeObjectURL).toHaveBeenCalledWith('blob:chat-asset');
  });

  it('fetches an image whose URL is refused, and revokes its object URL', async () => {
    imageResult = 'error';

    const { adapter, reads } = setup({ asset: photo });
    const { unmount } = show({ adapter, asset: photo });

    const image = await screen.findByRole('img', { name: 'photo one.png' });

    expect(image.getAttribute('src')).toBe('blob:chat-asset');
    expect(reads).toEqual(['/assets/a?depth=0', photoPath]);

    unmount();

    expect(revokeObjectURL).toHaveBeenCalledWith('blob:chat-asset');
  });

  it('shows an image as unavailable when its file is gone', async () => {
    imageResult = 'error';

    const { adapter } = setup({
      asset: photo,
      file: () => Response.json({ message: 'Gone' }, { status: 500 }),
    });

    show({ adapter, asset: photo });

    expect(await screen.findByRole('group', { name: 'photo one.png, unavailable' })).toBeTruthy();
  });

  it('stops an image that is still loading when the chat closes', async () => {
    imageResult = 'wait';

    const { adapter, reads } = setup({ asset: photo });
    const { unmount } = show({ adapter, asset: photo });

    await waitFor(() => expect(images[0]?.src).toBe(photoURL));

    unmount();

    expect(images[0]?.src).toBe('');
    expect(reads).toEqual(['/assets/a?depth=0']);
  });

  it('still reads a file of an unknown type to find its text', async () => {
    const asset = { filename: 'notes.xyz', mimeType: 'application/x-odd' };
    const { adapter, reads } = setup({ asset, file: () => new Response('odd but readable') });

    show({ adapter, asset });

    expect(await screen.findByText('odd but readable')).toBeTruthy();
    expect(reads).toEqual(['/assets/a?depth=0', '/assets/file/notes.xyz']);
  });

  it('calls an app’s own readAttachment, also one that wraps the REST adapter', async () => {
    const { adapter } = setup({ asset: photo });
    const own = {
      ...adapter,
      blob: new Blob(['own'], { type: 'image/png' }),
      readAttachment(this: { blob: Blob }) {
        return Promise.resolve({
          blob: this.blob,
          filename: 'photo one.png',
          mediaType: 'image/png',
          url: '/elsewhere',
        });
      },
    };

    show({ adapter: own, asset: photo });

    const image = await screen.findByRole('img', { name: 'photo one.png' });

    expect(image.getAttribute('src')).toBe('blob:chat-asset');
    expect(createObjectURL).toHaveBeenCalledWith(own.blob);
  });
});
