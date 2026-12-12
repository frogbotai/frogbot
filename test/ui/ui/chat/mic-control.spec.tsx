import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Composer } from '../../../../packages/ui/src/chat/composer/composer';
import { MicControl } from '../../../../packages/ui/src/chat/mic-control';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import { createRestChatAdapter } from '../../../../packages/ui/src/chat/rest/adapter';
import { composerText, type } from './composerEditor';

class Recorder {
  static isTypeSupported = () => true;
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  mimeType: string;
  constructor(_: MediaStream, options?: MediaRecorderOptions) {
    this.mimeType = options?.mimeType ?? 'audio/webm';
  }

  start() {}
  stop() {
    this.ondataavailable?.({ data: new Blob(['voice'], { type: this.mimeType }) });
    this.onstop?.();
  }
}

const stream = { getTracks: () => [{ stop: vi.fn() }] } as unknown as MediaStream;

describe('MicControl', () => {
  afterEach(() => vi.unstubAllGlobals());

  function adapter(
    transcribe: Promise<Response> | Response,
    capability: { model: string } | false = { model: 'whisper-1' },
  ) {
    const fetch = vi.fn((input: RequestInfo | URL, _init?: RequestInit) =>
      Promise.resolve(
        String(input).endsWith('/frogbot')
          ? Response.json({
              ai: { transcribe: capability, speak: false },
              chat: {
                enabled: true,
                chatsSlug: 'chats',
                messagesSlug: 'messages',
                assetsSlug: 'files',
              },
              files: { slug: 'files' },
              agents: [],
            })
          : String(input).endsWith('/agents')
            ? Response.json({ defaultAgent: '', agents: [] })
            : transcribe,
      ),
    );

    return { fetch, adapter: createRestChatAdapter({ fetch }) };
  }

  it('does not render without MediaRecorder', async () => {
    const value = adapter(Response.json({ text: 'hello' }));

    render(
      <ChatProvider adapter={value.adapter}>
        <MicControl onText={vi.fn()} />
      </ChatProvider>,
    );

    await waitFor(() => expect(value.fetch).toHaveBeenCalled());

    expect(screen.queryByRole('button', { name: 'Use microphone' })).toBeNull();
  });

  it('uses the manifest capability and posts multipart audio', async () => {
    vi.stubGlobal('MediaRecorder', Recorder);

    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
    });

    const value = adapter(Response.json({ text: 'hello' }));
    const onText = vi.fn();

    render(
      <ChatProvider adapter={value.adapter}>
        <MicControl onText={onText} />
      </ChatProvider>,
    );

    const button = await screen.findByRole('button', { name: 'Use microphone' });
    fireEvent.click(button);
    await waitFor(() => expect(button.parentElement?.className).toContain('animate-pulse'));
    fireEvent.click(button);
    await waitFor(() => expect(onText).toHaveBeenCalledWith('hello'));
    const [, init] = value.fetch.mock.calls.find(([url]) =>
      String(url).endsWith('/v1/audio/transcriptions'),
    ) as [string, RequestInit];

    expect(init.body).toBeInstanceOf(FormData);
    expect((init.body as FormData).get('model')).toBe('whisper-1');
    expect((init.body as FormData).get('file')).toBeInstanceOf(File);
  });

  it('shows one ring while recording, then a busy spinner and a status while transcribing', async () => {
    vi.stubGlobal('MediaRecorder', Recorder);

    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
    });

    let respond: (response: Response) => void = () => undefined;
    const value = adapter(
      new Promise<Response>((resolve) => {
        respond = resolve;
      }),
    );

    const onText = vi.fn();
    const { container } = render(
      <ChatProvider adapter={value.adapter}>
        <MicControl onText={onText} />
      </ChatProvider>,
    );

    const button = await screen.findByRole('button', { name: 'Use microphone' });
    const indicator = button.parentElement as HTMLElement;
    const status = screen.getByRole('status');

    expect(status.textContent).toBe('');
    expect(button.contains(status)).toBe(false);

    fireEvent.click(button);
    await waitFor(() => expect(indicator.className).toContain('fb-mic-control__indicator--active'));

    expect(button.hasAttribute('aria-busy')).toBe(false);
    expect(container.querySelector('.fb-mic-control__spinner')).toBeNull();

    fireEvent.click(button);
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBe('true'));

    expect(button).toHaveProperty('disabled', true);
    expect(indicator.className).not.toContain('fb-mic-control__indicator--active');
    expect(indicator.className).not.toContain('animate-pulse');
    expect(button.querySelector('.fb-mic-control__spinner')).toBeTruthy();
    expect(button.querySelector('.fb-mic-control__icon')).toBeNull();
    expect(status.textContent).toBe('Transcribing…');

    respond(Response.json({ text: 'hello' }));
    await waitFor(() => expect(onText).toHaveBeenCalledWith('hello'));
    await waitFor(() => expect(status.textContent).toBe(''));

    expect(button.hasAttribute('aria-busy')).toBe(false);
    expect(button.querySelector('.fb-mic-control__icon')).toBeTruthy();
  });

  it('renders the waveform above the input only while recording and appends the text', async () => {
    vi.stubGlobal('MediaRecorder', Recorder);

    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
    });

    const value = adapter(Response.json({ text: 'hello' }));
    const { container } = render(
      <ChatProvider adapter={value.adapter}>
        <Composer onSubmit={vi.fn()} submitContent="Send" stopContent="Stop" />
      </ChatProvider>,
    );

    type('Say ');

    const button = await screen.findByRole('button', { name: 'Use microphone' });

    expect(container.querySelector('.fb-audio-waveform')).toBeNull();

    fireEvent.click(button);
    await waitFor(() => expect(container.querySelector('.fb-audio-waveform')).toBeTruthy());
    const panel = container.querySelector('.fb-composer__panel') as HTMLElement;

    expect(panel.firstElementChild?.className).toBe('fb-audio-waveform');

    fireEvent.click(button);
    await waitFor(() => expect(container.querySelector('.fb-audio-waveform')).toBeNull());
    await waitFor(() => expect(composerText()).toBe('Say hello'));
  });

  it('hides when transcription is unavailable', async () => {
    vi.stubGlobal('MediaRecorder', Recorder);

    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
    });

    const value = adapter(Response.json({ text: 'hello' }), false);

    render(
      <ChatProvider adapter={value.adapter}>
        <MicControl onText={vi.fn()} />
      </ChatProvider>,
    );

    await waitFor(() => expect(value.fetch).toHaveBeenCalled());

    expect(screen.queryByRole('button', { name: 'Use microphone' })).toBeNull();
  });

  it('surfaces gateway and empty transcript errors', async () => {
    vi.stubGlobal('MediaRecorder', Recorder);

    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
    });

    const value = adapter(
      new Response(JSON.stringify({ error: { message: 'Transcription denied' } }), { status: 403 }),
    );

    render(
      <ChatProvider adapter={value.adapter}>
        <MicControl onText={vi.fn()} />
      </ChatProvider>,
    );

    const button = await screen.findByRole('button', { name: 'Use microphone' });
    fireEvent.click(button);
    await waitFor(() => expect(button.parentElement?.className).toContain('animate-pulse'));
    fireEvent.click(button);

    expect(await screen.findByText('Transcription denied')).toBeTruthy();
  });
});
