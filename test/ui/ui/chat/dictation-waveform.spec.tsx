import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DictationWaveform,
  smoothLevel,
  waveformLevel,
} from '../../../../packages/ui/src/chat/dictation-waveform';

const tone = (amplitude: number) =>
  Float32Array.from({ length: 1024 }, (_, index) => amplitude * Math.sin(index / 4));

describe('waveformLevel', () => {
  it('reads silence and noise below the gate as zero', () => {
    expect(waveformLevel(new Float32Array(1024))).toBe(0);
    expect(waveformLevel(tone(0.01))).toBe(0);
    expect(waveformLevel(new Float32Array(0))).toBe(0);
  });

  it('caps loud input at one', () => {
    expect(waveformLevel(tone(1))).toBe(1);
    expect(waveformLevel(new Float32Array(1024).fill(1))).toBe(1);
  });

  it('rises with loudness', () => {
    const levels = [0.02, 0.05, 0.1, 0.2, 0.3].map((amplitude) => waveformLevel(tone(amplitude)));

    levels.slice(1).forEach((level, index) => expect(level).toBeGreaterThan(levels[index] ?? 1));

    expect(levels[0]).toBeGreaterThan(0);
    expect(levels.at(-1)).toBeLessThanOrEqual(1);
  });
});

describe('smoothLevel', () => {
  it('stays put with no time passed and approaches the target over time', () => {
    expect(smoothLevel(0.2, 0.8, 0)).toBe(0.2);
    expect(smoothLevel(0.2, 0.8, 1000)).toBeCloseTo(0.8);
    expect(smoothLevel(0.5, 0.5, 16)).toBe(0.5);
  });

  it('rises faster than it falls', () => {
    const rise = smoothLevel(0, 1, 16);
    const fall = 1 - smoothLevel(1, 0, 16);

    expect(rise).toBeGreaterThan(0);
    expect(fall).toBeGreaterThan(0);
    expect(rise).toBeGreaterThan(fall);
  });

  it('never overshoots the target', () => {
    expect(smoothLevel(0, 1, 100)).toBeLessThanOrEqual(1);
    expect(smoothLevel(1, 0, 100)).toBeGreaterThanOrEqual(0);
  });
});

describe('DictationWaveform', () => {
  const stream = { getTracks: () => [] } as unknown as MediaStream;
  const close = vi.fn(() => Promise.resolve());
  const connect = vi.fn();

  function audioContext(source: () => { connect: typeof connect }) {
    return class {
      close = close;
      createAnalyser = () => ({ fftSize: 0, getFloatTimeDomainData: vi.fn() });
      createMediaStreamSource = source;
    };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    close.mockClear();
    connect.mockClear();
  });

  it('renders a hidden canvas and does nothing where AudioContext is missing', () => {
    const { container, unmount } = render(<DictationWaveform stream={stream} />);
    const canvas = container.querySelector('canvas.fb-dictation-waveform');

    expect(canvas?.getAttribute('aria-hidden')).toBe('true');

    unmount();
  });

  it('listens to the stream while shown and closes the audio context when removed', () => {
    const cancel = vi.fn();

    vi.stubGlobal(
      'AudioContext',
      audioContext(() => ({ connect })),
    );

    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn(() => 7),
    );

    vi.stubGlobal('cancelAnimationFrame', cancel);

    const { unmount } = render(<DictationWaveform stream={stream} />);

    expect(connect).toHaveBeenCalledOnce();
    expect(close).not.toHaveBeenCalled();

    unmount();

    expect(cancel).toHaveBeenCalledWith(7);
    expect(close).toHaveBeenCalledOnce();
  });

  it('stays an empty canvas and closes the context when the stream cannot be analysed', () => {
    const frame = vi.fn();

    vi.stubGlobal(
      'AudioContext',
      audioContext(() => {
        throw new DOMException('MediaStream has no audio track', 'InvalidStateError');
      }),
    );

    vi.stubGlobal('requestAnimationFrame', frame);

    const { container } = render(<DictationWaveform stream={stream} />);

    expect(container.querySelector('canvas.fb-dictation-waveform')).toBeTruthy();
    expect(close).toHaveBeenCalledOnce();
    expect(frame).not.toHaveBeenCalled();
  });

  it('stays an empty canvas when the browser refuses an audio context', () => {
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          throw new Error('Unavailable');
        }
      },
    );

    const { container } = render(<DictationWaveform stream={stream} />);

    expect(container.querySelector('canvas.fb-dictation-waveform')).toBeTruthy();
  });
});
