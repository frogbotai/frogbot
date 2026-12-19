import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatShell } from '../../../../packages/ui/src/chat/chat-shell';
import { MessagePart } from '../../../../packages/ui/src/chat/message-part';
import { ChatPanel } from '../../../../packages/ui/src/chat/panel/chat-panel';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import { createRestChatAdapter } from '../../../../packages/ui/src/chat/rest/adapter';

const apiBase = 'https://frogbot.example/custom-api';
const assetsSlug = 'private-assets';
const metadataPath = `/${assetsSlug}/asset-1?depth=0`;
const filePath = `/${assetsSlug}/file/chart%20one.png`;
const docxType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const largeHint =
  'Large file (11.2 MB). In long chats, older files may be left out to keep requests small.';

const reference = {
  type: 'file-reference',
  id: 'asset-1',
  filename: 'claimed.txt',
  mediaType: 'text/plain',
};

function settle(resolve: () => void): Promise<void> {
  return act(() => {
    resolve();

    return Promise.resolve();
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

function readBlob(blob: Blob) {
  return new Promise<string | ArrayBuffer | null>((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error ?? new Error('The blob could not be read.'));
    reader.readAsText(blob);
  });
}

function createAdapter(routes: Record<string, () => Response | Promise<Response>> = {}) {
  const fetch = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const path = String(input).slice(apiBase.length);

    if (routes[path]) return routes[path]();

    if (path === '/frogbot') {
      return Response.json({
        ai: { transcribe: false, speak: false },
        chat: { enabled: true, assetsSlug, chatsSlug: 'chats', messagesSlug: 'messages' },
        files: { slug: 'files' },
        agents: [],
      });
    }

    if (path === '/agents') return Response.json({ agents: [] });

    if (path === metadataPath) {
      return Response.json({ id: 'asset-1', filename: 'chart one.png', mimeType: 'image/png' });
    }

    if (path === filePath) {
      return new Response('image bytes', { headers: { 'content-type': 'image/png' } });
    }

    throw new Error(`Unexpected request: ${input}`);
  });

  const adapter = createRestChatAdapter({
    apiBase,
    fetch,
    headers: () => Promise.resolve({ Authorization: 'Bearer private-session' }),
  });

  return { ...adapter, fetch };
}

describe('file references', () => {
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:chat-asset');
  const revokeObjectURL = vi.fn();

  beforeEach(() => {
    createObjectURL.mockClear();
    revokeObjectURL.mockClear();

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

  it('loads metadata and image bytes with adapter credentials and preserves FilePart rendering', async () => {
    const metadata = deferred<Response>();
    const adapter = createAdapter({ [metadataPath]: () => metadata.promise });

    const { container, unmount } = render(
      <ChatProvider adapter={adapter}>
        <MessagePart part={{ ...reference, filename: 'chart.png' }} />
      </ChatProvider>,
    );

    const loading = screen.getByRole('group', { name: 'chart.png, loading' });

    expect(loading.dataset.state).toBe('loading');
    expect(loading.getAttribute('aria-busy')).toBe('true');
    expect(loading.querySelector('.fb-attachment-card__skeleton')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();

    await settle(() => {
      metadata.resolve(
        Response.json({ id: 'asset-1', filename: 'chart one.png', mimeType: 'image/png' }),
      );
    });

    const image = await screen.findByRole('img', { name: 'chart.png' });

    expect(image.getAttribute('src')).toBe('blob:chat-asset');
    expect(image.className).toBe('fb-file-part__image');
    expect(container.querySelector('figure')?.className).toBe('fb-file-part fb-file-part--image');
    expect(container.querySelector('figcaption')?.textContent).toBe('chart.png');
    expect(screen.queryByRole('group', { name: 'chart.png, loading' })).toBeNull();

    expect(adapter.fetch.mock.calls.map(([url]) => String(url))).toEqual([
      `${apiBase}/frogbot`,
      `${apiBase}/agents`,
      `${apiBase}${metadataPath}`,
      `${apiBase}${filePath}`,
    ]);

    for (const [, init] of adapter.fetch.mock.calls) {
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer private-session');
    }

    expect(await readBlob(createObjectURL.mock.calls[0][0])).toBe('image bytes');

    unmount();

    expect(revokeObjectURL).toHaveBeenCalledWith('blob:chat-asset');
  });

  it('renders an authenticated document as the existing downloadable link', async () => {
    const adapter = createAdapter({
      [metadataPath]: () =>
        Response.json({
          id: 'asset-1',
          filename: 'report.pdf',
          mimeType: 'application/pdf',
        }),
      [`/${assetsSlug}/file/report.pdf`]: () =>
        new Response('%PDF-1.7', { headers: { 'content-type': 'application/pdf' } }),
    });

    render(
      <ChatProvider adapter={adapter}>
        <MessagePart part={{ ...reference, filename: 'report.pdf' }} />
      </ChatProvider>,
    );

    const link = await screen.findByRole('link', { name: 'report.pdf' });

    expect(link.getAttribute('href')).toBe('blob:chat-asset');
    expect(link.getAttribute('download')).toBe('report.pdf');
    expect(link.className).toBe('fb-file-part fb-file-part--download');
    expect(await readBlob(createObjectURL.mock.calls[0][0])).toBe('%PDF-1.7');
    expect(screen.queryByText('Large file')).toBeNull();

    link.focus();

    expect(document.activeElement).toBe(link);
  });

  it('renders a text asset as a text card under the name in the message', async () => {
    const user = userEvent.setup();
    const adapter = createAdapter({
      [metadataPath]: () =>
        Response.json({ id: 'asset-1', filename: 'app.js.txt', mimeType: 'text/plain' }),
      [`/${assetsSlug}/file/app.js.txt`]: () =>
        new Response("console.log('hi');", { headers: { 'content-type': 'text/plain' } }),
    });

    render(
      <ChatProvider adapter={adapter}>
        <ChatShell panel={<ChatPanel />}>
          <MessagePart part={{ ...reference, filename: 'app.js' }} />
        </ChatShell>
      </ChatProvider>,
    );

    const card = await screen.findByRole('group', { name: 'app.js, JS, ready' });

    expect(card.dataset.state).toBe('text');
    expect(card.querySelector('.fb-attachment-card__snippet')?.textContent).toBe(
      "console.log('hi');",
    );
    expect(createObjectURL).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Open app.js' }));

    const panel = screen.getByRole('complementary', { name: 'Chat panel' });

    expect(within(panel).getByText('app.js')).toBeTruthy();

    await waitFor(() =>
      expect(panel.querySelector('code')?.textContent).toBe("console.log('hi');"),
    );
  });

  it('renders a Word asset as a text card from its stored text, and opens the file itself in the panel', async () => {
    const user = userEvent.setup();
    const text = '# Quarterly report\n\nIntro paragraph.';
    const adapter = createAdapter({
      [metadataPath]: () =>
        Response.json({ id: 'asset-1', filename: 'report.docx', mimeType: docxType, text }),
      [`/${assetsSlug}/file/report.docx`]: () =>
        new Response('PK not really a zip', { headers: { 'content-type': docxType } }),
    });

    window.history.replaceState(null, '', '/admin/chats/1');

    render(
      <ChatProvider adapter={adapter}>
        <ChatShell panel={<ChatPanel />}>
          <MessagePart part={{ ...reference, filename: 'report.docx', mediaType: docxType }} />
        </ChatShell>
      </ChatProvider>,
    );

    const card = await screen.findByRole('group', { name: 'report.docx, DOCX, ready' });

    expect(card.dataset.state).toBe('text');
    expect(card.querySelector('.fb-attachment-card__snippet')?.textContent).toBe(text);
    expect(adapter.fetch.mock.calls.some(([url]) => String(url).includes('/file/'))).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Open report.docx' }));

    const panel = screen.getByRole('complementary', { name: 'Chat panel' });

    await waitFor(() =>
      expect(adapter.fetch.mock.calls.some(([url]) => String(url).includes('/file/'))).toBe(true),
    );

    expect(await within(panel).findByText("This file isn't a readable Word file.")).toBeTruthy();
    expect(panel.querySelector('code')).toBeNull();
  });

  it('labels a Word asset with no extension DOCX', async () => {
    const adapter = createAdapter({
      [metadataPath]: () =>
        Response.json({ id: 'asset-1', filename: 'report', mimeType: docxType, text: '# Report' }),
    });

    render(
      <ChatProvider adapter={adapter}>
        <MessagePart part={{ ...reference, filename: 'report', mediaType: docxType }} />
      </ChatProvider>,
    );

    expect(await screen.findByRole('group', { name: 'report, DOCX, ready' })).toBeTruthy();
  });

  it('shows no large-file hint on a Word asset over 10 MB, since only its text is sent', async () => {
    const adapter = createAdapter({
      [metadataPath]: () =>
        Response.json({
          id: 'asset-1',
          filename: 'report.docx',
          mimeType: docxType,
          filesize: 11_200_000,
          text: '# Report',
        }),
    });

    render(
      <ChatProvider adapter={adapter}>
        <ChatShell panel={<ChatPanel />}>
          <MessagePart part={{ ...reference, filename: 'report.docx', mediaType: docxType }} />
        </ChatShell>
      </ChatProvider>,
    );

    const card = await screen.findByRole('group', { name: 'report.docx, DOCX, ready' });

    expect(card.className).not.toContain('fb-attachment-card--large');
    expect(card.getAttribute('aria-describedby')).toBeNull();
    expect(screen.queryByText('Large file')).toBeNull();
  });

  it('shows a Word asset stored without text as a download link', async () => {
    const adapter = createAdapter({
      [metadataPath]: () =>
        Response.json({ id: 'asset-1', filename: 'report.docx', mimeType: docxType, text: null }),
      [`/${assetsSlug}/file/report.docx`]: () =>
        new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00]), {
          headers: { 'content-type': docxType },
        }),
    });

    render(
      <ChatProvider adapter={adapter}>
        <MessagePart part={{ ...reference, filename: 'report.docx', mediaType: docxType }} />
      </ChatProvider>,
    );

    const link = await screen.findByRole('link', { name: 'report.docx' });

    expect(link.getAttribute('href')).toBe('blob:chat-asset');
    expect(screen.queryByTestId('attachment-card')).toBeNull();
  });

  it('labels a pasted text asset PASTED', async () => {
    const adapter = createAdapter({
      [metadataPath]: () =>
        Response.json({ id: 'asset-1', filename: 'pasted-1.txt', mimeType: 'text/plain' }),
      [`/${assetsSlug}/file/pasted-1.txt`]: () => new Response('Long pasted text'),
    });

    render(
      <ChatProvider adapter={adapter}>
        <MessagePart part={{ ...reference, filename: 'Pasted text', origin: 'paste' }} />
      </ChatProvider>,
    );

    expect(await screen.findByRole('group', { name: 'Pasted text, PASTED, ready' })).toBeTruthy();
  });

  it('shows the large-file hint on a text card over 10 MB', async () => {
    const adapter = createAdapter({
      [metadataPath]: () =>
        Response.json({
          id: 'asset-1',
          filename: 'notes.md',
          mimeType: 'text/markdown',
          filesize: 11_200_000,
        }),
      [`/${assetsSlug}/file/notes.md`]: () => new Response('# Notes'),
    });

    render(
      <ChatProvider adapter={adapter}>
        <MessagePart part={{ ...reference, filename: 'notes.md' }} />
      </ChatProvider>,
    );

    const card = await screen.findByRole('group', { name: 'notes.md, MD, ready' });

    expect(card.className).toContain('fb-attachment-card--large');
    expect(document.getElementById(card.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      largeHint,
    );
  });

  it.each([
    { filesize: 11_200_000, large: true },
    { filesize: 9_000_000, large: false },
  ])(
    'shows the large-file hint on an image of $filesize bytes: $large',
    async ({ filesize, large }) => {
      const adapter = createAdapter({
        [metadataPath]: () =>
          Response.json({
            id: 'asset-1',
            filename: 'chart one.png',
            mimeType: 'image/png',
            filesize,
          }),
      });

      render(
        <ChatProvider adapter={adapter}>
          <MessagePart part={{ ...reference, filename: 'chart.png' }} />
        </ChatProvider>,
      );

      await screen.findByRole('img', { name: 'chart.png' });

      expect(Boolean(screen.queryByText('Large file'))).toBe(large);
      expect(Boolean(screen.queryByText(largeHint))).toBe(large);
    },
  );

  it.each([
    { path: metadataPath, status: 403 },
    { path: metadataPath, status: 404 },
    { path: filePath, status: 403 },
    { path: filePath, status: 500 },
  ])('shows an unavailable attachment when $path returns $status', async ({ path, status }) => {
    const adapter = createAdapter({
      [path]: () => Response.json({ message: 'Private server details' }, { status }),
    });

    render(
      <ChatProvider adapter={adapter}>
        <MessagePart part={reference} />
      </ChatProvider>,
    );

    const card = await screen.findByRole('group', { name: 'claimed.txt, unavailable' });

    expect(card.dataset.state).toBe('unavailable');
    expect(within(card).getByText('claimed.txt')).toBeTruthy();
    expect(within(card).getByText('Unavailable')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByText('Private server details')).toBeNull();
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(String(adapter.fetch.mock.calls.at(-1)?.[0])).toBe(`${apiBase}${path}`);
  });

  it('does not request an attachment without a chat provider', () => {
    render(<MessagePart part={reference} />);

    const card = screen.getByRole('group', { name: 'claimed.txt, unavailable' });

    expect(card.dataset.state).toBe('unavailable');
    expect(within(card).getByText('Unavailable')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('shows an unavailable attachment when the adapter cannot read attachments', async () => {
    const { readAttachment: _read, ...adapter } = createAdapter();

    render(
      <ChatProvider adapter={adapter}>
        <MessagePart part={reference} />
      </ChatProvider>,
    );

    const card = await screen.findByRole('group', { name: 'claimed.txt, unavailable' });

    expect(card.dataset.state).toBe('unavailable');
    expect(screen.queryByRole('alert')).toBeNull();

    expect(adapter.fetch.mock.calls.map(([url]) => String(url)).sort()).toEqual([
      `${apiBase}/agents`,
      `${apiBase}/frogbot`,
    ]);
  });

  it('renders a user PDF file-reference as an AttachmentCard tile that opens in the panel', async () => {
    const user = userEvent.setup();
    const adapter = createAdapter({
      [metadataPath]: () =>
        Response.json({
          id: 'asset-1',
          filename: 'report.pdf',
          mimeType: 'application/pdf',
        }),
      [`/${assetsSlug}/file/report.pdf`]: () =>
        new Response('%PDF-1.7', { headers: { 'content-type': 'application/pdf' } }),
    });

    window.history.replaceState(null, '', '/admin/chats/1');

    render(
      <ChatProvider adapter={adapter}>
        <ChatShell panel={<ChatPanel />}>
          <MessagePart
            role="user"
            part={{ ...reference, filename: 'report.pdf', mediaType: 'application/pdf' }}
          />
        </ChatShell>
      </ChatProvider>,
    );

    const card = await screen.findByRole('group', { name: 'report.pdf, PDF, ready' });

    expect(card.dataset.state).toBe('ready');

    await user.click(screen.getByRole('button', { name: 'Open report.pdf' }));

    expect(
      within(screen.getByRole('complementary', { name: 'Chat panel' })).getByText('report.pdf'),
    ).toBeTruthy();
  });

  it('falls back to a clickable file tile when a stored Office file has empty text', async () => {
    const adapter = createAdapter({
      [metadataPath]: () =>
        Response.json({ id: 'asset-1', filename: 'blank.docx', mimeType: docxType, text: '' }),
    });

    render(
      <ChatProvider adapter={adapter}>
        <ChatShell panel={<ChatPanel />}>
          <MessagePart
            role="user"
            part={{ ...reference, filename: 'blank.docx', mediaType: docxType }}
          />
        </ChatShell>
      </ChatProvider>,
    );

    const card = await screen.findByRole('group', { name: 'blank.docx, DOCX, ready' });

    expect(card.dataset.state).toBe('ready');
    expect(within(card).getByText('blank.docx')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open blank.docx' })).toBeTruthy();
  });

  it('aborts an old reference and ignores its late metadata when the message changes', async () => {
    const metadata = deferred<Response>();
    const adapter = createAdapter({
      [metadataPath]: () => metadata.promise,
      [`/${assetsSlug}/asset-2?depth=0`]: () =>
        Response.json({ id: 'asset-2', filename: 'chart one.png', mimeType: 'image/png' }),
    });

    const { rerender } = render(
      <ChatProvider adapter={adapter}>
        <MessagePart part={reference} />
      </ChatProvider>,
    );

    await waitFor(() =>
      expect(adapter.fetch.mock.calls.some(([url]) => String(url).endsWith(metadataPath))).toBe(
        true,
      ),
    );

    const signal = adapter.fetch.mock.calls.find(([url]) => String(url).endsWith(metadataPath))?.[1]
      ?.signal;

    rerender(
      <ChatProvider adapter={adapter}>
        <MessagePart part={{ ...reference, id: 'asset-2', filename: 'chart.png' }} />
      </ChatProvider>,
    );

    await screen.findByRole('img', { name: 'chart.png' });

    expect(signal?.aborted).toBe(true);

    await settle(() => {
      metadata.resolve(
        Response.json({ id: 'asset-1', filename: 'stale.png', mimeType: 'image/png' }),
      );
    });

    expect(screen.getByRole('img').getAttribute('alt')).toBe('chart.png');
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(adapter.fetch.mock.calls.some(([url]) => String(url).includes('stale.png'))).toBe(false);
  });

  it('aborts pending bytes without creating an object URL after unmount', async () => {
    const bytes = deferred<Response>();
    const adapter = createAdapter({ [filePath]: () => bytes.promise });

    const { unmount } = render(
      <ChatProvider adapter={adapter}>
        <MessagePart part={reference} />
      </ChatProvider>,
    );

    await waitFor(() =>
      expect(adapter.fetch.mock.calls.some(([url]) => String(url).endsWith(filePath))).toBe(true),
    );

    const signal = adapter.fetch.mock.calls.find(([url]) => String(url).endsWith(filePath))?.[1]
      ?.signal;

    unmount();

    expect(signal?.aborted).toBe(true);

    await settle(() => {
      bytes.resolve(new Response('late bytes'));
    });

    expect(createObjectURL).not.toHaveBeenCalled();
  });
});
