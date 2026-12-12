import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { $getRoot, UNDO_COMMAND } from 'lexical';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Composer } from '../../../../packages/ui/src/chat/composer/composer';
import { MicControl } from '../../../../packages/ui/src/chat/mic-control';
import { ChatProvider } from '../../../../packages/ui/src/chat/provider';
import { createRestChatAdapter } from '../../../../packages/ui/src/chat/rest/adapter';
import { composerEditor, composerText, type } from './composerEditor';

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
    await waitFor(() => expect(onText).toHaveBeenCalledWith({ text: 'hello', partial: '' }));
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
    await waitFor(() => expect(onText).toHaveBeenCalledWith({ text: 'hello', partial: '' }));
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

  describe('with dictate', () => {
    type Options = Parameters<NonNullable<ReturnType<typeof createRestChatAdapter>['dictate']>>[0];

    function dictating({
      getUserMedia = vi.fn().mockResolvedValue(stream),
      onStart,
      transcribe = false,
    }: {
      getUserMedia?: () => Promise<MediaStream>;
      onStart?: (options: Options) => void;
      transcribe?: boolean;
    } = {}) {
      vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });

      const value = adapter(Response.json({ text: 'clip' }), transcribe && { model: 'whisper-1' });
      const calls: Options[] = [];
      let fail: (error: Error) => void = () => undefined;
      const dictate = vi.fn(
        (options: Options) =>
          new Promise<void>((resolve, reject) => {
            calls.push(options);
            fail = reject;
            options.signal.addEventListener('abort', () => resolve());
            onStart?.(options);
          }),
      );

      const onSubmit = vi.fn();
      const view = render(
        <ChatProvider adapter={{ ...value.adapter, dictate }}>
          <Composer onSubmit={onSubmit} submitContent="Send" stopContent="Stop" />
        </ChatProvider>,
      );

      const say = (text: string, final = false) => act(() => calls.at(-1)?.onText({ text, final }));
      const partial = () => view.container.querySelector('.fb-composer__partial')?.textContent;
      const start = async () => {
        fireEvent.click(await screen.findByRole('button', { name: 'Use microphone' }));
        await waitFor(() => expect(dictate).toHaveBeenCalledOnce());
      };

      return {
        ...view,
        dictate,
        fetch: value.fetch,
        onSubmit,
        partial,
        say,
        start,
        calls,
        signal: () => calls.at(-1)?.signal,
        fail: (error: Error) => act(() => fail(error)),
      };
    }

    it('shows the mic for dictate alone and writes words live, faded until final', async () => {
      const value = dictating();
      type('Say');
      await value.start();

      value.say('hel');

      expect(value.partial()).toBe(' hel');
      expect(composerText()).toBe('Say');

      value.say('hello', true);

      expect(value.partial()).toBeUndefined();
      expect(composerText()).toBe('Say hello');

      value.say('world');

      expect(value.partial()).toBe(' world');
      expect(composerText()).toBe('Say hello');

      fireEvent.click(screen.getByRole('button', { name: 'Use microphone' }));
      await waitFor(() => expect(composerText()).toBe('Say hello world'));

      expect(value.signal()?.aborted).toBe(true);
      expect(value.partial()).toBeUndefined();
    });

    it('runs only dictate when the adapter can also transcribe', async () => {
      const value = dictating({ transcribe: true });
      await value.start();
      value.say('live', true);
      fireEvent.click(screen.getByRole('button', { name: 'Use microphone' }));
      await waitFor(() => expect(composerText()).toBe('live'));

      expect(
        value.fetch.mock.calls.some(([url]) => String(url).endsWith('/v1/audio/transcriptions')),
      ).toBe(false);
    });

    it('stops dictation on send and sends the words shown', async () => {
      const value = dictating();
      await value.start();
      value.say('Ship it', true);
      value.say('today');

      fireEvent.click(screen.getByRole('button', { name: 'Send' }));

      expect(value.signal()?.aborted).toBe(true);

      await waitFor(() => expect(value.onSubmit).toHaveBeenCalledOnce());

      expect(value.onSubmit.mock.calls[0]?.[0]).toMatchObject({ text: 'Ship it today' });

      value.say('late', true);
      await waitFor(() => expect(composerText()).toBe(''));

      expect(value.partial()).toBeUndefined();
    });

    it('undoes a whole dictation in one step', async () => {
      const value = dictating();
      type('Note:');
      await value.start();
      value.say('one');
      value.say('one two', true);
      value.say('three');
      fireEvent.click(screen.getByRole('button', { name: 'Use microphone' }));
      await waitFor(() => expect(composerText()).toBe('Note: one two three'));

      act(() => {
        composerEditor().dispatchCommand(UNDO_COMMAND, undefined);
      });

      await waitFor(() => expect(composerText()).toBe('Note:'));
    });

    it('keeps one copy of the words when the adapter changes identity mid-dictation', async () => {
      vi.stubGlobal('navigator', {
        mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
      });

      const value = adapter(Response.json({ text: 'clip' }), false);
      const calls: Options[] = [];
      const service = (options: Options) =>
        new Promise<void>((resolve) => {
          calls.push(options);
          options.signal.addEventListener('abort', () => resolve());
        });

      const App = () => (
        <ChatProvider adapter={{ ...value.adapter, dictate: (options) => service(options) }}>
          <Composer onSubmit={vi.fn()} submitContent="Send" stopContent="Stop" />
        </ChatProvider>
      );

      const view = render(<App />);

      fireEvent.click(await screen.findByRole('button', { name: 'Use microphone' }));
      await waitFor(() => expect(calls).toHaveLength(1));
      act(() => calls[0]?.onText({ text: 'hello', final: true }));
      act(() => calls[0]?.onText({ text: 'wor', final: false }));
      view.rerender(<App />);
      act(() => calls[0]?.onText({ text: 'world', final: true }));
      fireEvent.click(screen.getByRole('button', { name: 'Use microphone' }));

      await waitFor(() => expect(composerText()).toBe('hello world'));

      expect(view.container.querySelector('.fb-composer__partial')).toBeNull();
    });

    it('leaves no faded words to undo back to when the person types mid-dictation', async () => {
      const value = dictating();
      type('Note');
      await value.start();
      value.say('alpha');
      type('!');
      value.say('alpha beta', true);
      fireEvent.click(screen.getByRole('button', { name: 'Use microphone' }));
      await waitFor(() => expect(value.signal()?.aborted).toBe(true));

      for (let step = 0; step < 4; step++) {
        act(() => {
          composerEditor().dispatchCommand(UNDO_COMMAND, undefined);
        });

        await waitFor(() => expect(value.partial()).toBeUndefined());
      }
    });

    it('keeps one copy of the words after an undo while still dictating', async () => {
      const value = dictating();
      type('Note');
      await value.start();
      value.say('alpha', true);
      type('!');
      value.say('beta');

      act(() => {
        composerEditor().dispatchCommand(UNDO_COMMAND, undefined);
      });

      value.say('beta gamma', true);
      fireEvent.click(screen.getByRole('button', { name: 'Use microphone' }));

      await waitFor(() => expect(composerText()).toBe('Note alpha beta gamma'));

      expect(value.partial()).toBeUndefined();
    });

    it('shows a dictate failure and keeps the settled words', async () => {
      const value = dictating();
      await value.start();
      value.say('kept', true);
      value.say('lost');

      value.fail(new Error('Speech service unavailable'));

      expect(await screen.findByText('Speech service unavailable')).toBeTruthy();
      expect(composerText()).toBe('kept');
      expect(value.partial()).toBeUndefined();
    });

    const mic = () => screen.getByRole('button', { name: 'Use microphone' });

    const stopped = async (value: ReturnType<typeof dictating>) => {
      fireEvent.click(mic());
      await waitFor(() => expect(value.partial()).toBeUndefined());
      await waitFor(() => expect(mic().hasAttribute('disabled')).toBe(false));
    };

    const fixWord = (word: string, offset: number, insert: string) =>
      act(() => {
        composerEditor().update(
          () => {
            const node = $getRoot()
              .getAllTextNodes()
              .find((text) => text.getTextContent().includes(word));

            const at = (node?.getTextContent().indexOf(word) ?? 0) + offset;

            node?.select(at, at).insertText(insert);
          },
          { discrete: true },
        );
      });

    it('sends final and faded words exactly once on Enter', async () => {
      const value = dictating();
      await value.start();
      value.say('Ship it', true);
      value.say('to');
      value.say('today');
      fireEvent.keyDown(screen.getByRole('textbox', { name: 'Message' }), { key: 'Enter' });
      await waitFor(() => expect(value.onSubmit).toHaveBeenCalledOnce());

      expect(value.onSubmit.mock.calls[0]?.[0]).toMatchObject({ text: 'Ship it today' });
    });

    it('keeps a fix to a settled word when the mic is stopped', async () => {
      const value = dictating();
      await value.start();
      value.say('Helo world', true);
      fixWord('Helo', 3, 'l');
      await stopped(value);

      expect(composerText()).toBe('Hello world');
    });

    it('sends a fix to a settled word made while the mic is on', async () => {
      const value = dictating();
      await value.start();
      value.say('Helo world', true);
      fixWord('Helo', 3, 'l');
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
      await waitFor(() => expect(value.onSubmit).toHaveBeenCalledOnce());

      expect(value.onSubmit.mock.calls[0]?.[0]).toMatchObject({ text: 'Hello world' });
    });

    it('keeps a comma typed after settled words in place when the next words arrive', async () => {
      const value = dictating();
      await value.start();
      value.say('Hello', true);
      type(',');
      value.say('world');
      value.say('world', true);
      await stopped(value);

      expect(composerText()).toBe('Hello, world');
    });

    it('puts a second dictation after the first', async () => {
      const value = dictating();
      type('Note:');
      await value.start();
      value.say('one');
      value.say('one', true);
      await stopped(value);
      fireEvent.click(mic());
      await waitFor(() => expect(value.calls).toHaveLength(2));
      value.say('two');
      value.say('two three', true);
      value.say('four');
      await stopped(value);

      expect(composerText()).toBe('Note: one two three four');
    });

    it('writes words reported as soon as dictate starts only once', async () => {
      const value = dictating({
        onStart: (options) => options.onText({ text: 'Hello', final: true }),
      });

      await value.start();
      await waitFor(() => expect(composerText()).toBe('Hello'));
      value.say('world');
      value.say('world', true);
      await stopped(value);

      expect(composerText()).toBe('Hello world');
    });

    it('keeps Send greyed out until dictation shows words', async () => {
      const value = dictating();
      await value.start();
      await act(() => Promise.resolve());

      expect(screen.getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(true);

      value.say('hi');

      expect(screen.getByRole('button', { name: 'Send' }).hasAttribute('disabled')).toBe(false);
    });

    it('starts one dictation when the mic is tapped twice quickly', async () => {
      const grants: ((stream: MediaStream) => void)[] = [];
      const value = dictating({
        getUserMedia: () => new Promise<MediaStream>((resolve) => grants.push(resolve)),
      });

      fireEvent.click(await screen.findByRole('button', { name: 'Use microphone' }));
      fireEvent.click(mic());

      await act(() => {
        grants.forEach((grant) => grant(stream));

        return Promise.resolve();
      });

      await waitFor(() => expect(value.calls).toHaveLength(1));
      await stopped(value);

      expect(value.dictate).toHaveBeenCalledOnce();
      expect(value.signal()?.aborted).toBe(true);
    });
  });
});
