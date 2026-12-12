import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { STOP_WAIT_MS } from '../../../../packages/ui/src/chat/dictation';
import { useMic, useTranscription } from '../../../../packages/ui/src/chat/use-transcription';

type DictateOptions = Parameters<NonNullable<Parameters<typeof useTranscription>[0]['dictate']>>[0];

class Recorder {
  static instances: Recorder[] = [];
  static isTypeSupported = vi.fn((_type: string) => true);
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  mimeType: string;

  constructor(_: MediaStream, options?: MediaRecorderOptions) {
    this.mimeType = options?.mimeType ?? 'audio/webm';
    Recorder.instances.push(this);
  }

  start() {}

  stop() {
    this.ondataavailable?.({ data: new Blob(['voice'], { type: this.mimeType }) });
    this.onstop?.();
  }
}

const track = { stop: vi.fn() };
const stream = { getTracks: () => [track] } as unknown as MediaStream;
const close = vi.fn();
const connect = vi.fn();
const getFloatTimeDomainData = vi.fn((data: Float32Array) => data.fill(0.5));
const analyser = {
  fftSize: 0,
  frequencyBinCount: 128,
  getFloatTimeDomainData,
  smoothingTimeConstant: 0,
};

class Context {
  close = close;
  createAnalyser = vi.fn(() => analyser);
  createMediaStreamSource = vi.fn(() => ({ connect }));
}

describe('useTranscription', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Recorder.instances = [];
    track.stop.mockClear();
    close.mockClear();
    connect.mockClear();
    getFloatTimeDomainData.mockClear();
  });

  function setup(getUserMedia = vi.fn().mockResolvedValue(stream), text = 'spoken words') {
    vi.stubGlobal('MediaRecorder', Recorder);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    const transcribe = vi.fn().mockResolvedValue(text);
    const onText = vi.fn();

    return {
      ...renderHook(() => useTranscription({ transcribe, onText })),
      getUserMedia,
      onText,
      transcribe,
    };
  }

  it('records, transcribes, and appends text', async () => {
    const result = setup();
    await act(() => result.result.current.start());

    expect(result.result.current.status).toBe('recording');

    act(() => result.result.current.stop());
    await waitFor(() => expect(result.result.current.status).toBe('idle'));

    expect(result.transcribe).toHaveBeenCalledWith(expect.any(File));
    expect(result.onText).toHaveBeenCalledWith({ text: 'spoken words', partial: '' });
    expect(track.stop).toHaveBeenCalledOnce();
  });

  it('samples audio and tears the analyser down on stop', async () => {
    const frame = vi.fn<(callback: FrameRequestCallback) => number>();
    const cancel = vi.fn();
    vi.stubGlobal('AudioContext', Context);
    vi.stubGlobal('requestAnimationFrame', frame);
    vi.stubGlobal('cancelAnimationFrame', cancel);
    const result = setup();
    await act(() => result.result.current.start());

    expect(analyser.fftSize).toBe(256);
    expect(analyser.smoothingTimeConstant).toBe(0.8);
    expect(connect).toHaveBeenCalledWith(analyser);

    act(() => frame.mock.calls[0]?.[0](0));

    expect(result.result.current.audioData?.[0]).toBe(0.5);

    act(() => result.result.current.stop());
    await waitFor(() => expect(result.result.current.status).toBe('idle'));

    expect(cancel).toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
    expect(result.result.current.audioData).toBeNull();
  });

  it('closes the analyser when unmounted', async () => {
    vi.stubGlobal('AudioContext', Context);

    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn(() => 1),
    );

    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const result = setup();
    await act(() => result.result.current.start());
    result.unmount();

    expect(close).toHaveBeenCalledOnce();
  });

  it('continues recording when the analyser cannot initialize', async () => {
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          throw new Error('Unavailable');
        }
      },
    );

    const result = setup();
    await act(() => result.result.current.start());

    expect(result.result.current.status).toBe('recording');
    expect(result.result.current.audioData).toBeNull();

    act(() => result.result.current.stop());

    await waitFor(() =>
      expect(result.onText).toHaveBeenCalledWith({ text: 'spoken words', partial: '' }),
    );
  });

  it('surfaces permission errors and returns idle', async () => {
    const result = setup(
      vi.fn().mockRejectedValue(new DOMException('Permission denied', 'NotAllowedError')),
    );

    await act(() => result.result.current.start());

    expect(result.result.current.status).toBe('idle');
    expect(result.result.current.error).toBe('Permission denied');
  });

  it('stops tracks when unmounted while recording', async () => {
    const result = setup();
    await act(() => result.result.current.start());
    result.unmount();

    expect(track.stop).toHaveBeenCalledOnce();
  });

  it('falls back to mp4 recording on Safari', async () => {
    Recorder.isTypeSupported.mockImplementation((type) => type === 'audio/mp4');
    const result = setup();
    await act(() => result.result.current.start());

    expect(Recorder.instances[0]?.mimeType).toBe('audio/mp4');
  });

  it('surfaces empty transcripts without appending text', async () => {
    const result = setup(undefined, '   ');
    await act(() => result.result.current.start());
    act(() => result.result.current.stop());
    await waitFor(() => expect(result.result.current.error).toBe('No speech detected'));

    expect(result.onText).not.toHaveBeenCalled();
  });

  describe('with dictate', () => {
    function dictation({ resolveOnAbort = true } = {}) {
      track.stop.mockClear();
      const calls: DictateOptions[] = [];
      let finish: () => void = () => undefined;
      let fail: (error: Error) => void = () => undefined;
      const dictate = vi.fn(
        (options: DictateOptions) =>
          new Promise<void>((resolve, reject) => {
            calls.push(options);
            finish = resolve;
            fail = reject;
            if (resolveOnAbort) options.signal.addEventListener('abort', () => resolve());
          }),
      );

      vi.stubGlobal('MediaRecorder', Recorder);

      vi.stubGlobal('navigator', {
        mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
      });

      const transcribe = vi.fn().mockResolvedValue('clip text');
      const onText = vi.fn();
      const onOpen = vi.fn<(stopNow: () => void) => void>();
      const onClose = vi.fn();
      const hook = renderHook(() => useMic({ dictate, transcribe, onClose, onOpen, onText }));
      const say = (text: string, final = false) => act(() => calls.at(-1)?.onText({ text, final }));

      return {
        ...hook,
        dictate,
        onClose,
        onOpen,
        onText,
        say,
        transcribe,
        options: () => {
          const options = calls.at(-1);

          if (!options) throw new Error('dictate was not called');

          return options;
        },
        finish: () => act(() => finish()),
        fail: (error: Error) => act(() => fail(error)),
      };
    }

    it('streams the mic to dictate, never records a clip or calls transcribe', async () => {
      const value = dictation();
      await act(() => value.result.current.start());
      await waitFor(() => expect(value.dictate).toHaveBeenCalledOnce());

      expect(value.options().stream).toBe(stream);
      expect(value.result.current.status).toBe('recording');
      expect(Recorder.instances).toHaveLength(0);

      act(() => value.result.current.stop());
      await waitFor(() => expect(value.result.current.status).toBe('idle'));

      expect(value.transcribe).not.toHaveBeenCalled();
    });

    it('reports the whole dictation so far, settled words and the partial tail', async () => {
      const value = dictation();
      await act(() => value.result.current.start());
      await waitFor(() => expect(value.dictate).toHaveBeenCalled());

      value.say('hel');

      expect(value.onText).toHaveBeenLastCalledWith({ text: '', partial: 'hel' });

      value.say('hello');

      expect(value.onText).toHaveBeenLastCalledWith({ text: '', partial: 'hello' });

      value.say('Hello there.', true);

      expect(value.onText).toHaveBeenLastCalledWith({ text: 'Hello there.', partial: '' });

      value.say('how');

      expect(value.onText).toHaveBeenLastCalledWith({ text: 'Hello there.', partial: ' how' });

      value.say(' How are you?', true);

      expect(value.onText).toHaveBeenLastCalledWith({
        text: 'Hello there. How are you?',
        partial: '',
      });
    });

    it('stops the tracks and aborts at Stop, then commits the last words and ignores later ones', async () => {
      const value = dictation({ resolveOnAbort: false });
      await act(() => value.result.current.start());
      await waitFor(() => expect(value.dictate).toHaveBeenCalled());
      value.say('almost');

      act(() => value.result.current.stop());

      expect(track.stop).toHaveBeenCalledOnce();
      expect(value.options().signal.aborted).toBe(true);
      expect(value.result.current.status).toBe('transcribing');

      value.say('almost done', true);
      value.finish();
      await waitFor(() => expect(value.result.current.status).toBe('idle'));

      expect(value.onText).toHaveBeenLastCalledWith({ text: 'almost done', partial: '' });

      value.say('late words', true);

      expect(value.onText).toHaveBeenLastCalledWith({ text: 'almost done', partial: '' });
    });

    it('commits the partial when dictate does not resolve within the stop wait', async () => {
      const value = dictation({ resolveOnAbort: false });
      await act(() => value.result.current.start());
      await waitFor(() => expect(value.dictate).toHaveBeenCalled());
      value.say('slow service');
      vi.useFakeTimers();

      act(() => value.result.current.stop());

      act(() => {
        vi.advanceTimersByTime(STOP_WAIT_MS - 1);
      });

      expect(value.result.current.status).toBe('transcribing');

      act(() => {
        vi.advanceTimersByTime(1);
      });

      vi.useRealTimers();

      expect(value.result.current.status).toBe('idle');
      expect(value.onText).toHaveBeenLastCalledWith({ text: 'slow service', partial: '' });
    });

    it('opens the composer link before dictate starts, and its stop does not wait', async () => {
      const value = dictation({ resolveOnAbort: false });
      await act(() => value.result.current.start());

      expect(value.onOpen).toHaveBeenCalledOnce();

      await waitFor(() => expect(value.dictate).toHaveBeenCalled());
      value.say('send now');

      const [stopNow] = value.onOpen.mock.calls[0] ?? [];

      act(() => stopNow?.());

      expect(value.onText).toHaveBeenLastCalledWith({ text: 'send now', partial: '' });
      expect(value.onClose).toHaveBeenCalledOnce();

      await waitFor(() => expect(value.result.current.status).toBe('idle'));
    });

    it('shows a rejection, keeps settled words and drops the partial', async () => {
      const value = dictation();
      await act(() => value.result.current.start());
      await waitFor(() => expect(value.dictate).toHaveBeenCalled());
      value.say('kept', true);
      value.say('dropped');

      value.fail(new Error('Socket closed'));
      await waitFor(() => expect(value.result.current.error).toBe('Socket closed'));

      expect(value.onText).toHaveBeenLastCalledWith({ text: 'kept', partial: '' });
      expect(value.result.current.status).toBe('idle');
      expect(track.stop).toHaveBeenCalledOnce();
    });

    it('shows nothing for a rejection after Stop', async () => {
      const value = dictation({ resolveOnAbort: false });
      await act(() => value.result.current.start());
      await waitFor(() => expect(value.dictate).toHaveBeenCalled());
      value.say('words');

      act(() => value.result.current.stop());
      value.fail(new Error('Aborted'));
      await waitFor(() => expect(value.result.current.status).toBe('idle'));

      expect(value.result.current.error).toBeUndefined();
      expect(value.onText).toHaveBeenLastCalledWith({ text: 'words', partial: '' });
    });

    it('ends the run when unmounted mid-dictation', async () => {
      const value = dictation();
      await act(() => value.result.current.start());
      await waitFor(() => expect(value.dictate).toHaveBeenCalled());
      value.say('cut off');

      value.unmount();

      expect(value.options().signal.aborted).toBe(true);
      expect(track.stop).toHaveBeenCalledOnce();
      expect(value.onText).toHaveBeenLastCalledWith({ text: 'cut off', partial: '' });
    });

    it('records with dictate alone, without MediaRecorder', () => {
      vi.stubGlobal('navigator', {
        mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
      });

      const dictate = vi.fn(() => Promise.resolve());
      const { result } = renderHook(() => useTranscription({ dictate, onText: vi.fn() }));

      expect(result.current.canRecord).toBe(true);
    });
  });
});
