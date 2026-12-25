import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { $getRoot, UNDO_COMMAND } from 'lexical';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Composer } from '../../../../packages/ui/src/chat/composer/composer';
import { STOP_WAIT_MS } from '../../../../packages/ui/src/chat/dictation';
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
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function adapter(
    transcribe: Promise<Response> | Response,
    capability: { model: string; stream?: boolean } | false = { model: 'whisper-1' },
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
        <MicControl onError={vi.fn()} onText={vi.fn()} />
      </ChatProvider>,
    );

    await waitFor(() => expect(value.fetch).toHaveBeenCalled());

    expect(screen.queryByRole('button', { name: 'Dictate' })).toBeNull();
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
        <MicControl onError={vi.fn()} onText={onText} />
      </ChatProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Dictate' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Stop dictation' }));
    await waitFor(() => expect(onText).toHaveBeenCalledWith({ text: 'hello', partial: '' }));
    const [, init] = value.fetch.mock.calls.find(([url]) =>
      String(url).endsWith('/v1/audio/transcriptions'),
    ) as [string, RequestInit];

    expect(init.body).toBeInstanceOf(FormData);
    expect((init.body as FormData).get('model')).toBe('whisper-1');
    expect((init.body as FormData).get('file')).toBeInstanceOf(File);
  });

  it('grows into a recorder while recording, then shows Finishing with a busy Stop until the text arrives', async () => {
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
    const onRecordingChange = vi.fn();
    const { container } = render(
      <ChatProvider adapter={value.adapter}>
        <MicControl onError={vi.fn()} onText={onText} onRecordingChange={onRecordingChange} />
      </ChatProvider>,
    );

    const mic = await screen.findByRole('button', { name: 'Dictate' });

    expect(screen.getByRole('status').textContent).toBe('');
    expect(mic.contains(screen.getByRole('status'))).toBe(false);
    expect(container.querySelector('.fb-mic-control--recording')).toBeNull();
    expect(onRecordingChange).toHaveBeenLastCalledWith(false);

    fireEvent.click(mic);
    const stop = await screen.findByRole('button', { name: 'Stop dictation' });
    const recorder = container.querySelector('.fb-mic-control.fb-mic-control--recording');

    expect(recorder).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Dictate' })).toBeNull();
    expect(recorder?.querySelector('.fb-mic-control__lane .fb-dictation-waveform')).toBeTruthy();
    expect(recorder?.querySelector('.fb-mic-control__time')?.textContent).toBe('0:00');
    expect(recorder?.querySelector('.fb-mic-control__finishing')).toBeNull();
    expect(stop.hasAttribute('aria-busy')).toBe(false);
    expect(stop.querySelector('.fb-mic-control__spinner')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Listening');
    expect(onRecordingChange).toHaveBeenLastCalledWith(true);

    fireEvent.click(stop);
    await waitFor(() => expect(stop.getAttribute('aria-busy')).toBe('true'));

    expect(stop.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('button', { name: 'Finishing dictation…' })).toBe(stop);
    expect(screen.queryByRole('button', { name: 'Stop dictation' })).toBeNull();
    expect(
      stop.querySelector('.fb-mic-control__spinner.fb-glow-spinner .fb-glow-spinner__ring'),
    ).toBeTruthy();
    expect(stop.querySelector('svg')).toBeNull();
    expect(container.querySelector('.fb-dictation-waveform')).toBeNull();
    expect(container.querySelector('.fb-mic-control__finishing')?.textContent).toBe('Finishing…');
    expect(container.querySelector('.fb-mic-control__time')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Finishing dictation');
    expect(onRecordingChange).toHaveBeenLastCalledWith(true);

    fireEvent.click(stop);

    expect(
      value.fetch.mock.calls.filter(([url]) => String(url).endsWith('/v1/audio/transcriptions')),
    ).toHaveLength(1);

    respond(Response.json({ text: 'hello' }));
    await waitFor(() => expect(onText).toHaveBeenCalledWith({ text: 'hello', partial: '' }));
    await screen.findByRole('button', { name: 'Dictate' });

    expect(container.querySelector('.fb-mic-control--recording')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('');
    expect(onRecordingChange).toHaveBeenLastCalledWith(false);
  });

  it('counts the recording time in minutes and seconds', async () => {
    vi.stubGlobal('MediaRecorder', Recorder);

    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
    });

    const value = adapter(Response.json({ text: 'hello' }));
    const { container } = render(
      <ChatProvider adapter={value.adapter}>
        <MicControl onError={vi.fn()} onText={vi.fn()} />
      </ChatProvider>,
    );

    const mic = await screen.findByRole('button', { name: 'Dictate' });

    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });

    await act(async () => {
      fireEvent.click(mic);
      await Promise.resolve();
    });

    await vi.waitFor(() =>
      expect(container.querySelector('.fb-mic-control__time')?.textContent).toBe('0:00'),
    );

    act(() => {
      vi.advanceTimersByTime(65_000);
    });

    expect(container.querySelector('.fb-mic-control__time')?.textContent).toBe('1:05');
  });

  it('hides the pickers and widens the row while recording, then appends the text', async () => {
    vi.stubGlobal('MediaRecorder', Recorder);

    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
    });

    const value = adapter(Response.json({ text: 'hello' }));
    const { container } = render(
      <ChatProvider adapter={value.adapter}>
        <Composer
          onSubmit={vi.fn()}
          submitContent="Send"
          stopContent="Stop"
          modelPicker={<button type="button">Model</button>}
        />
      </ChatProvider>,
    );

    type('Say ');

    const controls = container.querySelector('.fb-composer__controls') as HTMLElement;
    const pickers = container.querySelector('.fb-composer__extras') as HTMLElement;

    fireEvent.click(await screen.findByRole('button', { name: 'Dictate' }));
    await waitFor(() => expect(pickers.hidden).toBe(true));

    expect(controls.classList.contains('fb-composer__controls--recording')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Model' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Stop dictation' }));
    await waitFor(() => expect(composerText()).toBe('Say hello'));
    await waitFor(() => expect(pickers.hidden).toBe(false));

    expect(controls.classList.contains('fb-composer__controls--recording')).toBe(false);
    expect(screen.getByRole('button', { name: 'Model' })).toBeTruthy();
  });

  it('hides when transcription is unavailable', async () => {
    vi.stubGlobal('MediaRecorder', Recorder);

    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
    });

    const value = adapter(Response.json({ text: 'hello' }), false);

    render(
      <ChatProvider adapter={value.adapter}>
        <MicControl onError={vi.fn()} onText={vi.fn()} />
      </ChatProvider>,
    );

    await waitFor(() => expect(value.fetch).toHaveBeenCalled());

    expect(screen.queryByRole('button', { name: 'Dictate' })).toBeNull();
  });

  it('reports a failure to onError and shows nothing in the control', async () => {
    vi.stubGlobal('MediaRecorder', Recorder);

    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
    });

    const value = adapter(
      new Response(JSON.stringify({ error: { message: 'Transcription denied' } }), { status: 403 }),
    );

    const onError = vi.fn();

    render(
      <ChatProvider adapter={value.adapter}>
        <MicControl onError={onError} onText={vi.fn()} />
      </ChatProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Dictate' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Stop dictation' }));

    await waitFor(() => expect(onError).toHaveBeenCalledOnce());

    expect(onError.mock.calls[0][0]).toEqual(new Error('Transcription denied'));
    expect(screen.queryByText('Transcription denied')).toBeNull();
    expect(screen.getByRole('button', { name: 'Dictate' })).toBeTruthy();
  });

  it("gives the composer's onError a mic failure as a dictation error", async () => {
    vi.stubGlobal('MediaRecorder', Recorder);

    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
    });

    const value = adapter(
      new Response(JSON.stringify({ error: { message: 'Transcription denied' } }), { status: 403 }),
    );

    const onError = vi.fn();

    render(
      <ChatProvider adapter={value.adapter}>
        <Composer onError={onError} onSubmit={vi.fn()} submitContent="Send" stopContent="Stop" />
      </ChatProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Dictate' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Stop dictation' }));

    await waitFor(() => expect(onError).toHaveBeenCalledOnce());

    expect(onError).toHaveBeenCalledWith(new Error('Transcription denied'), 'dictation');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  describe('with dictate', () => {
    type Options = Parameters<NonNullable<ReturnType<typeof createRestChatAdapter>['dictate']>>[0];

    function dictating({
      getUserMedia = vi.fn().mockResolvedValue(stream),
      onStart,
      resolveOnAbort = true,
      transcribe = false,
    }: {
      getUserMedia?: () => Promise<MediaStream>;
      onStart?: (options: Options) => void;
      resolveOnAbort?: boolean;
      transcribe?: boolean;
    } = {}) {
      vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });

      const value = adapter(Response.json({ text: 'clip' }), {
        model: transcribe ? 'whisper-1' : 'live',
        stream: true,
      });

      const calls: Options[] = [];
      let fail: (error: Error) => void = () => undefined;
      const dictate = vi.fn(
        (options: Options) =>
          new Promise<void>((resolve, reject) => {
            calls.push(options);
            fail = reject;
            if (resolveOnAbort) options.signal.addEventListener('abort', () => resolve());
            onStart?.(options);
          }),
      );

      const onError = vi.fn();
      const onSubmit = vi.fn();
      const view = render(
        <ChatProvider adapter={{ ...value.adapter, dictate }}>
          <Composer onError={onError} onSubmit={onSubmit} submitContent="Send" stopContent="Stop" />
        </ChatProvider>,
      );

      const say = (text: string, final = false) => act(() => calls.at(-1)?.onText({ text, final }));
      const partial = () => view.container.querySelector('.fb-composer__partial')?.textContent;
      const start = async () => {
        fireEvent.click(await screen.findByRole('button', { name: 'Dictate' }));
        await waitFor(() => expect(dictate).toHaveBeenCalledOnce());
      };

      return {
        ...view,
        dictate,
        fetch: value.fetch,
        onError,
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

      fireEvent.click(screen.getByRole('button', { name: 'Stop dictation' }));
      await waitFor(() => expect(composerText()).toBe('Say hello world'));

      expect(value.signal()?.aborted).toBe(true);
      expect(value.partial()).toBeUndefined();
    });

    it('shows Finishing after Stop until the wait for the last words runs out', async () => {
      const value = dictating({ resolveOnAbort: false });
      await value.start();
      value.say('slow service');
      vi.useFakeTimers();

      fireEvent.click(screen.getByRole('button', { name: 'Stop dictation' }));

      expect(value.signal()?.aborted).toBe(true);
      expect(value.container.querySelector('.fb-mic-control__status')?.textContent).toBe(
        'Finishing dictation',
      );
      expect(value.container.querySelector('.fb-mic-control__finishing')).toBeTruthy();
      expect(value.container.querySelector('.fb-composer__extras')?.hasAttribute('hidden')).toBe(
        true,
      );

      act(() => {
        vi.advanceTimersByTime(STOP_WAIT_MS - 1);
      });

      expect(screen.queryByRole('button', { name: 'Dictate' })).toBeNull();

      act(() => {
        vi.advanceTimersByTime(1);
      });

      vi.useRealTimers();

      await screen.findByRole('button', { name: 'Dictate' });

      expect(composerText()).toBe('slow service');
      expect(value.container.querySelector('.fb-composer__extras')?.hasAttribute('hidden')).toBe(
        false,
      );
    });

    it('records a clip, not dictate, when the manifest says the model cannot stream', async () => {
      vi.stubGlobal('navigator', {
        mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
      });

      vi.stubGlobal('MediaRecorder', Recorder);

      const value = adapter(Response.json({ text: 'from the clip' }), {
        model: 'whisper-1',
        stream: false,
      });

      const dictate = vi.fn(() => Promise.resolve());

      render(
        <ChatProvider adapter={{ ...value.adapter, dictate }}>
          <Composer onSubmit={vi.fn()} submitContent="Send" stopContent="Stop" />
        </ChatProvider>,
      );

      fireEvent.click(await screen.findByRole('button', { name: 'Dictate' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Stop dictation' }));
      await waitFor(() => expect(composerText()).toBe('from the clip'));

      expect(dictate).not.toHaveBeenCalled();
    });

    it('runs only dictate when the adapter can also transcribe', async () => {
      const value = dictating({ transcribe: true });
      await value.start();
      value.say('live', true);
      fireEvent.click(screen.getByRole('button', { name: 'Stop dictation' }));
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
      fireEvent.click(screen.getByRole('button', { name: 'Stop dictation' }));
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

      const value = adapter(Response.json({ text: 'clip' }), { model: 'live', stream: true });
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

      fireEvent.click(await screen.findByRole('button', { name: 'Dictate' }));
      await waitFor(() => expect(calls).toHaveLength(1));
      act(() => calls[0]?.onText({ text: 'hello', final: true }));
      act(() => calls[0]?.onText({ text: 'wor', final: false }));
      view.rerender(<App />);
      act(() => calls[0]?.onText({ text: 'world', final: true }));
      fireEvent.click(screen.getByRole('button', { name: 'Stop dictation' }));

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
      fireEvent.click(screen.getByRole('button', { name: 'Stop dictation' }));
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
      fireEvent.click(screen.getByRole('button', { name: 'Stop dictation' }));

      await waitFor(() => expect(composerText()).toBe('Note alpha beta gamma'));

      expect(value.partial()).toBeUndefined();
    });

    it('reports a dictate failure and keeps the settled words', async () => {
      const value = dictating();
      await value.start();
      value.say('kept', true);
      value.say('lost');

      value.fail(new Error('Speech service unavailable'));

      await waitFor(() =>
        expect(value.onError).toHaveBeenCalledWith(
          new Error('Speech service unavailable'),
          'dictation',
        ),
      );

      expect(composerText()).toBe('kept');
      expect(value.partial()).toBeUndefined();
    });

    const mic = () => screen.getByRole('button', { name: 'Dictate' });

    const stopped = async (value: ReturnType<typeof dictating>) => {
      fireEvent.click(screen.getByRole('button', { name: 'Stop dictation' }));
      await waitFor(() => expect(value.partial()).toBeUndefined());
      await screen.findByRole('button', { name: 'Dictate' });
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

      fireEvent.click(await screen.findByRole('button', { name: 'Dictate' }));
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
