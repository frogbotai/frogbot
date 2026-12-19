'use client';

import { useEffect, useRef } from 'react';

const barWidth = 2;
const barPitch = 6;
const scrollSpeed = 72;
const edgeFade = 24;
const quietPattern = [0.3, 0.5, 1, 0.7, 0.4, 0.7];

type WaveformBar = { level: number; opacity: number };

/** Loudness from 0 to 1: RMS above a noise gate, on a square-root curve so speech fills the lane. */
export function waveformLevel(samples: Float32Array) {
  let sum = 0;

  for (const sample of samples) sum += sample * sample;

  const rms = Math.sqrt(sum / Math.max(1, samples.length));

  return Math.min(1, Math.sqrt(Math.max(0, rms - 0.01) / 0.99) * 2.4);
}

/** Moves `from` toward `to`: fast as speech starts (35 ms), slower as it fades (90 ms). */
export function smoothLevel(from: number, to: number, elapsed: number) {
  const time = to > from ? 35 : 90;

  return from + (to - from) * (1 - Math.exp(-elapsed / time));
}

function listen(stream: MediaStream) {
  let audio: AudioContext | undefined;

  try {
    audio = new AudioContext();
    const analyser = audio.createAnalyser();

    audio.createMediaStreamSource(stream).connect(analyser);

    return { audio, analyser };
  } catch {
    void audio?.close();

    return undefined;
  }
}

function draw(
  canvas: HTMLCanvasElement,
  bars: readonly WaveformBar[],
  offset: number,
  still: number | undefined,
) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const context = canvas.getContext('2d');

  if (!context || !width || !height) return;

  const ratio = window.devicePixelRatio || 1;

  if (canvas.width !== Math.round(width * ratio)) canvas.width = Math.round(width * ratio);
  if (canvas.height !== Math.round(height * ratio)) canvas.height = Math.round(height * ratio);

  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  context.fillStyle = getComputedStyle(canvas).color;

  for (let index = 0; index <= width / barPitch; index += 1) {
    const x = width - barWidth - barPitch * index - offset;

    if (x <= 0) break;

    const bar =
      still === undefined
        ? bars[bars.length - 1 - index]
        : { level: still * (quietPattern[index % quietPattern.length] ?? 1), opacity: 1 };

    const edge = Math.min(1, Math.max(0, Math.min(x, width - x - barWidth) / edgeFade));
    const barHeight = 2 + (bar?.level ?? 0) * (height - 2);

    context.globalAlpha = (bar?.opacity ?? 0.5) * edge * edge * (3 - 2 * edge);
    context.beginPath();

    context.roundRect(
      Math.round(x * ratio) / ratio,
      (height - barHeight) / 2,
      barWidth,
      barHeight,
      1,
    );

    context.fill();
  }

  context.globalAlpha = 1;
}

/**
 * A scrolling waveform of the microphone: thin bars in the text colour, newest on the right, dimmed
 * while it's quiet. Holds still with reduced motion. Draws nothing where the browser can't analyse audio.
 */
export function DictationWaveform({ stream }: { stream: MediaStream }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;

    if (!canvas || typeof AudioContext === 'undefined') return;

    const input = listen(stream);

    if (!input) return;

    const { audio, analyser } = input;
    const samples = new Float32Array(1024);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const bars: WaveformBar[] = [];
    let level = 0;
    let opacity = 0.5;
    let offset = 0;
    let last = performance.now();
    let frame = 0;

    analyser.fftSize = samples.length;

    const tick = (now: number) => {
      const elapsed = Math.min(100, now - last);

      last = now;
      analyser.getFloatTimeDomainData(samples);
      level = smoothLevel(level, waveformLevel(samples), elapsed);
      opacity += ((level > 0.04 ? 1 : 0.5) - opacity) * (1 - Math.exp(-elapsed / 100));

      if (!reduced) offset += (scrollSpeed * elapsed) / 1000;

      while (offset >= barPitch) {
        bars.push({ level, opacity });
        if (bars.length > 400) bars.shift();
        offset -= barPitch;
      }

      draw(canvas, bars, offset, reduced ? level : undefined);
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      void audio.close();
    };
  }, [stream]);

  return <canvas ref={canvasRef} className="fb-dictation-waveform" aria-hidden="true" />;
}
