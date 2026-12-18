import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Composer } from '../../../../packages/ui/src/chat/composer/composer';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import { createRestChatAdapter } from '../../../../packages/ui/src/chat/rest/adapter';
import { composerText } from './composerEditor';

const mic = vi.hoisted(() => ({
  chunks: [] as Uint8Array[],
  ended: false,
  wake: undefined as (() => void) | undefined,
  rates: [] as number[],
}));

vi.mock('../../../../packages/ui/src/chat/pcm-chunks', () => ({
  preparePcmChunks: () => Promise.resolve(),
  pcmChunks: (_stream: MediaStream, { sampleRate }: { sampleRate: number }) => {
    mic.rates.push(sampleRate);

    async function* read() {
      while (true) {
        const chunk = mic.chunks.shift();
        if (chunk) {
          yield chunk;
          continue;
        }

        if (mic.ended) return;

        await new Promise<void>((resolve) => {
          mic.wake = resolve;
        });
      }
    }

    const generator = read();
    const finish = generator.return.bind(generator);

    generator.return = (value) => {
      mic.ended = true;
      mic.wake?.();

      return finish(value);
    };

    return generator;
  },
}));

const stop = vi.fn();
const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream;
const encoder = new TextEncoder();

function liveServer() {
  let events!: ReadableStreamDefaultController<Uint8Array>;
  const opened: unknown[] = [];
  const sent: number[] = [];
  let ended = false;

  const route = (input: RequestInfo | URL, init?: RequestInit): Response => {
    const url = String(input);

    if (url.endsWith('/frogbot')) {
      return Response.json({
        ai: {
          transcribe: { model: 'openai/gpt-realtime-whisper', stream: true, language: 'en' },
          speak: false,
        },
        chat: { enabled: true, chatsSlug: 'chats', messagesSlug: 'messages', assetsSlug: 'files' },
        agents: [],
      });
    }

    if (url.endsWith('/agents')) return Response.json({ defaultAgent: '', agents: [] });

    if (url.endsWith('/v1/audio/transcriptions/live')) {
      opened.push(JSON.parse(String(init?.body)));

      return new Response(
        new ReadableStream<Uint8Array>({
          start: (controller) => {
            events = controller;
          },
        }),
        { headers: { 'Content-Type': 'text/event-stream' } },
      );
    }

    if (url.endsWith('/live/s1/end')) {
      ended = true;

      return new Response(null, { status: 204 });
    }

    if (url.endsWith('/live/s1')) {
      sent.push((init?.body as Uint8Array).byteLength);

      return new Response(null, { status: 204 });
    }

    return Response.json({}, { status: 404 });
  };

  const fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
    Promise.resolve(route(input, init)),
  );

  return {
    fetch,
    opened,
    sent,
    ended: () => ended,
    send: (event: string, data: unknown) =>
      events.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)),
    drop: () => events.error(new TypeError('network error')),
    close: () => events.close(),
  };
}

function renderChat() {
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) } });

  const server = liveServer();
  const onError = vi.fn();
  const view = render(
    <ChatProvider adapter={createRestChatAdapter({ fetch: server.fetch })}>
      <Composer onError={onError} onSubmit={vi.fn()} submitContent="Send" stopContent="Stop" />
    </ChatProvider>,
  );

  const partial = () => view.container.querySelector('.fb-composer__partial')?.textContent;
  const start = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Dictate' }));
    await waitFor(() => expect(server.opened).toHaveLength(1));
    server.send('session', { id: 's1' });
  };

  return { ...view, server, onError, partial, start };
}

describe('REST adapter live dictation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    mic.chunks = [];
    mic.ended = false;
    mic.rates = [];
    stop.mockClear();
  });

  it('sends the mic to the live route and shows words as they arrive', async () => {
    const value = renderChat();
    await value.start();

    expect(value.server.opened[0]).toEqual({
      model: 'openai/gpt-realtime-whisper',
      sampleRate: 24000,
      language: 'en',
    });
    expect(mic.rates).toEqual([24000]);

    mic.chunks.push(new Uint8Array(4800));
    mic.wake?.();
    await waitFor(() => expect(value.server.sent).toEqual([4800]));

    value.server.send('text', { text: 'Hel', final: false });
    await waitFor(() => expect(value.partial()).toBe('Hel'));

    value.server.send('text', { text: 'Hello there', final: true });
    await waitFor(() => expect(composerText()).toBe('Hello there'));

    fireEvent.click(screen.getByRole('button', { name: 'Stop dictation' }));
    await waitFor(() => expect(value.server.ended()).toBe(true));

    value.server.send('text', { text: 'again', final: true });
    value.server.send('done', {});
    value.server.close();

    await screen.findByRole('button', { name: 'Dictate' });

    expect(composerText()).toBe('Hello there again');
    expect(value.onError).not.toHaveBeenCalled();
  });

  it.each([
    ['unavailable', 'Transcription is unavailable'],
    ['no-speech', 'No speech detected'],
    ['failed', 'Dictation failed'],
  ])('shows the mic message for the %s code, never the vendor text', async (code, message) => {
    const value = renderChat();
    await value.start();

    value.server.send('error', { code });
    value.server.close();

    await waitFor(() => expect(value.onError).toHaveBeenCalledOnce());

    expect(value.onError.mock.calls[0]?.[0].message).toBe(message);
  });

  it('keeps the settled words, drops the partial and stops the mic when the connection drops', async () => {
    const value = renderChat();
    await value.start();

    value.server.send('text', { text: 'Hello', final: true });
    value.server.send('text', { text: 'wor', final: false });
    await waitFor(() => expect(value.partial()).toBe(' wor'));

    value.server.drop();

    await waitFor(() => expect(value.onError).toHaveBeenCalledOnce());

    expect(value.onError.mock.calls[0]?.[0].message).toBe('Dictation failed');
    expect(composerText()).toBe('Hello');
    expect(value.partial()).toBeUndefined();
    expect(stop).toHaveBeenCalled();

    await screen.findByRole('button', { name: 'Dictate' });
  });
});
